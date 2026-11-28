import { HtmlLocator } from "@effect/ui/html/testing"
import { attemptTurn, projectFor, type Game, type TurnAttempt } from "@settle/game-engine"
import { Array, Effect, Option } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame, scarcePlentyGame } from "../../test/development-fixture"
import { purchaseGame } from "../../test/game-fixture"
import { discardGame, offerGame } from "../../test/online-fixture"
import { fakeRoom } from "../../test/online-room"
import { css, text } from "../../test/scene"
import { playTable } from "../../test/table"
import { type OnlineModel } from "../app/online"

const { role } = HtmlLocator

const button = (name: string | RegExp) => role("button", { name })

/** `viewer`'s tab of `game`, after `version` views, as the room numbers them. */
const tab = (game: Game, viewer: "A" | "B" | "C", version = 0): OnlineModel => {
	const model = fakeRoom({ kind: "playing", game }).tab(viewer)

	return { ...model, held: Option.map(model.held, held => ({ ...held, version })) }
}

const accepted = (game: Game, attempt: TurnAttempt) => {
	const result = attemptTurn({ game, attempt })

	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error("Expected the fixture action to apply")

	return result.game
}

const discarding = (game: Game, viewer: "B" | "C") => {
	const { turn } = projectFor({ game, viewer })

	// Abort the test when the fixture does not owe this seat's discard.
	if (turn.kind !== "discarding") throw new Error("Expected a discard")

	return turn
}

describe("discard draft", () => {
	it("discards exactly the cards entered, and only once they match what the seat owes", () => {
		const { expected } = discarding(discardGame(), "B")

		return playTable(tab(discardGame(), "B"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* page.expect(button("Discard cards")).toBeDisabled()
				yield* page.type(css("#discard-lumber"), "2")
				yield* page.type(css("#discard-wool"), "2")
				yield* page.expect(button("Discard cards")).toBeDisabled()
				yield* page.type(css("#discard-grain"), "1")
				yield* page.click(button("Discard cards"))

				expect(attempts()).toEqual([
					{
						kind: "discard",
						expected,
						cards: { lumber: 2, wool: 2, grain: 1, brick: 0, ore: 0 },
					},
				])
			}),
		)
	})

	it("refuses more than the seat holds and counts that are not whole", () =>
		playTable(tab(discardGame(), "B"), ({ page }) =>
			Effect.gen(function* () {
				yield* page.type(css("#discard-lumber"), "5")
				yield* page.expect(button("Discard cards")).toBeDisabled()
				yield* page.type(css("#discard-lumber"), "-1")
				yield* page.expect(button("Discard cards")).toBeDisabled()
				yield* page.type(css("#discard-lumber"), "1.5")
				yield* page.expect(button("Discard cards")).toBeDisabled()
			}),
		))

	it("keeps the draft and the token while another owing seat discards first", () => {
		const game = discardGame()
		const { expected } = discarding(game, "B")

		const others = accepted(game, {
			kind: "discard",
			expected: discarding(game, "C").expected,
			cards: { lumber: 2, wool: 2, grain: 0, brick: 0, ore: 0 },
		})

		return playTable(tab(game, "B"), ({ page, attempts, show }) =>
			Effect.gen(function* () {
				yield* page.type(css("#discard-lumber"), "2")
				show(tab(others, "B", 1))
				yield* page.expect(css("#discard-lumber")).toHaveValue("2")
				yield* page.type(css("#discard-wool"), "2")
				yield* page.type(css("#discard-grain"), "1")
				yield* page.click(button("Discard cards"))
				expect(Array.map(attempts(), attempt => attempt.expected)).toEqual([expected])
			}),
		)
	})

	it("starts over for a discard under another token", () =>
		playTable(tab(discardGame(), "B"), ({ page, show }) =>
			Effect.gen(function* () {
				yield* page.type(css("#discard-lumber"), "2")
				// Seat C's token stands in for any other; a page never changes seats this way.
				show(tab(discardGame(), "C"))
				yield* page.expect(css("#discard-lumber")).toHaveValue("0")
			}),
		))

	it("keeps the draft but disables it while an action awaits the room", () => {
		const model = tab(discardGame(), "B")

		return playTable(model, ({ page, show }) =>
			Effect.gen(function* () {
				yield* page.type(css("#discard-lumber"), "2")
				show({ ...model, pending: Option.some(1) })
				yield* page.expect(css("#discard-lumber")).toHaveValue("2")
				yield* page.expect(css("#discard-lumber")).toBeDisabled()
			}),
		)
	})
})

describe("trade draft", () => {
	const game = purchaseGame()
	const expected = { generation: game.generation, revision: game.revision, seat: "A" as const }

	it("offers the entered terms to the opened seat, focusing the first field", () =>
		playTable(tab(game, "A"), ({ page, attempts, focused }) =>
			Effect.gen(function* () {
				yield* page.expect(css("#trade-give-lumber")).toHaveCount(0)
				yield* page.click(button("Propose as seat A to seat B"))
				expect(focused()).toEqual(["trade-give-lumber"])
				yield* page.type(css("#trade-give-brick"), "1.5")
				yield* page.expect(button("Send offer")).toBeDisabled()
				yield* page.type(css("#trade-give-brick"), "20")
				yield* page.expect(button("Send offer")).toBeDisabled()
				yield* page.type(css("#trade-give-brick"), "1")
				yield* page.type(css("#trade-receive-ore"), "2")
				yield* page.click(button("Send offer"))

				expect(attempts()).toEqual([
					{
						kind: "propose-trade",
						expected,
						to: "B",
						terms: {
							give: { brick: 1, lumber: 0, wool: 0, grain: 0, ore: 0 },
							receive: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 2 },
						},
					},
				])
			}),
		))

	it("starts blank for another seat and keeps nothing typed for the first", () =>
		playTable(tab(game, "A"), ({ page, focused }) =>
			Effect.gen(function* () {
				yield* page.click(button("Propose as seat A to seat B"))
				yield* page.type(css("#trade-give-brick"), "1")
				yield* page.click(button("Propose as seat A to seat C"))
				yield* page.expect(css("#trade-give-brick")).toHaveValue("0")
				expect(focused()).toEqual(["trade-give-lumber", "trade-give-lumber"])
			}),
		))

	it("counters an open offer with the responder's own token", () => {
		const offered = offerGame()

		return playTable(tab(offered, "B"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* page.click(button("Counter as seat B"))
				yield* page.expect(text("Editing counter as seat B to seat A.")).toExist()
				yield* page.type(css("#trade-give-ore"), "1")
				yield* page.type(css("#trade-receive-brick"), "1")
				yield* page.click(button("Send counteroffer"))

				expect(attempts()).toEqual([
					{
						kind: "counter-trade",
						expected: {
							generation: offered.generation,
							revision: offered.revision,
							seat: "B",
						},
						terms: {
							give: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 1 },
							receive: { brick: 1, lumber: 0, wool: 0, grain: 0, ore: 0 },
						},
					},
				])
			}),
		)
	})

	it("drops the draft on a newer view, without replacing the button that opens it", () =>
		playTable(tab(game, "A"), ({ page, show }) =>
			Effect.gen(function* () {
				yield* page.click(button("Propose as seat A to seat B"))
				yield* page.type(css("#trade-give-brick"), "1")
				const opener = page.root.query(button("Propose as seat A to seat B"))
				show(tab(game, "A", 1))
				yield* page.expect(css("#trade-give-brick")).toHaveCount(0)
				// The same host element, so a focused opener keeps its focus.
				expect(page.root.query(button("Propose as seat A to seat B"))).toBe(opener)
				// The dropped draft does not come back.
				yield* page.click(button("Propose as seat A to seat B"))
				yield* page.expect(css("#trade-give-brick")).toHaveValue("0")
			}),
		))

	it("keeps the draft when the room only rearms its clocks", () => {
		const model = tab(game, "A")

		return playTable(model, ({ page, show }) =>
			Effect.gen(function* () {
				yield* page.click(button("Propose as seat A to seat B"))
				yield* page.type(css("#trade-give-brick"), "1")
				show({ ...model, held: Option.map(model.held, held => ({ ...held, absent: ["C"] })) })
				yield* page.expect(css("#trade-give-brick")).toHaveValue("1")
			}),
		)
	})
})

describe("card choice", () => {
	const game = developmentGame({ card: "monopoly", beforeRoll: false })

	const plays = Array.filter(
		(() => {
			const { turn } = projectFor({ game, viewer: "A" })

			return turn.kind === "actions" ? turn.plays : []
		})(),
		play => play.kind === "play-monopoly",
	)

	it("opens, changes and plays the chosen card, focusing the picker", () => {
		// Abort the test if the fixture has no second resource to choose.
		const last = Option.getOrThrow(Array.last(plays))

		return playTable(tab(game, "A"), ({ page, attempts, focused }) =>
			Effect.gen(function* () {
				yield* page.click(button("Choose monopoly"))
				expect(focused()).toEqual(["development-choice"])
				yield* page.change(css("#development-choice"), last.resource)
				yield* page.expect(css("#development-choice")).toHaveValue(last.resource)
				yield* page.click(button("Play selected card"))
				expect(attempts()).toEqual([last])
			}),
		)
	})

	it("offers only the resources the bank holds", () =>
		playTable(tab(scarcePlentyGame(1), "A"), ({ page }) =>
			Effect.gen(function* () {
				yield* page.click(button("Choose year-of-plenty"))
				yield* page.expect(role("option", { name: "1 ore" })).toExist()
				yield* page.expect(css("#development-choice option")).toHaveCount(1)
			}),
		))

	it("cancels without sending and returns focus to the opener", () =>
		playTable(tab(game, "A"), ({ page, attempts, focused }) =>
			Effect.gen(function* () {
				yield* page.click(button("Choose monopoly"))
				yield* page.click(button("Cancel card choice"))
				yield* page.expect(button("Play selected card")).toHaveCount(0)
				expect(focused()).toEqual(["development-choice", "development-open-play-monopoly"])
				expect(attempts()).toEqual([])
			}),
		))

	it("drops the choice on a newer view", () =>
		playTable(tab(game, "A"), ({ page, show }) =>
			Effect.gen(function* () {
				yield* page.click(button("Choose monopoly"))
				show(tab(game, "A", 1))
				yield* page.expect(button("Play selected card")).toHaveCount(0)
				yield* page.expect(button("Choose monopoly")).toExist()
			}),
		))

	it("disables playing, and not cancelling, while the tab may not send", () => {
		const model = tab(game, "A")

		return playTable(model, ({ page, show }) =>
			Effect.gen(function* () {
				yield* page.click(button("Choose monopoly"))
				yield* page.expect(button("Play selected card")).toBeDisabled(false)

				for (const blocked of [
					{ ...model, pending: Option.some(4) },
					{ ...model, connection: { kind: "waiting", epoch: 1, attempt: 1 } },
					{ ...model, connection: { kind: "connecting", epoch: 2, attempt: 1, seated: true } },
					{ ...model, connection: { kind: "unavailable" } },
					{ ...model, connection: { kind: "stopped", reason: "seat-unknown" } },
				] satisfies ReadonlyArray<OnlineModel>) {
					show(blocked)
					yield* page.expect(button("Play selected card")).toBeDisabled()
					yield* page.expect(button("Cancel card choice")).toBeDisabled(false)
				}
			}),
		)
	})
})

describe("maritime choice", () => {
	const game = purchaseGame()

	const offered = (() => {
		const { turn } = projectFor({ game, viewer: "A" })

		// Abort the test if the fixture offers no exchange.
		return Option.getOrThrow(Array.head(turn.kind === "actions" ? turn.maritime : []))
	})()

	const pair = `${offered.give}:${offered.receive}`

	it("exchanges the chosen pair and offers no button until one is chosen", () =>
		playTable(tab(game, "A"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* page.expect(button("Exchange cards")).toHaveCount(0)
				yield* page.change(css("#maritime-pair"), pair)
				yield* page
					.expect(text(new RegExp(`^Pay \\d ${offered.give}\\. Receive 1 ${offered.receive}\\.$`)))
					.toExist()
				yield* page.click(button("Exchange cards"))
				expect(attempts()).toEqual([offered])
			}),
		))

	it("takes the choice back, and drops it on a newer view", () =>
		playTable(tab(game, "A"), ({ page, show }) =>
			Effect.gen(function* () {
				yield* page.change(css("#maritime-pair"), pair)
				yield* page.change(css("#maritime-pair"), "")
				yield* page.expect(button("Exchange cards")).toHaveCount(0)
				yield* page.change(css("#maritime-pair"), pair)
				yield* page.expect(button("Exchange cards")).toExist()
				show(tab(game, "A", 1))
				yield* page.expect(button("Exchange cards")).toHaveCount(0)
				yield* page.expect(css("#maritime-pair")).toHaveValue("")
			}),
		))
})
