import {
	attemptTurn,
	type CardVector,
	projectFor,
	type Game,
	type TurnAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Effect, Option, pipe, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { type AppModel } from "../../src/app/root"
import { developmentWords } from "../../src/lib/wording"
import { fakeRoom } from "../fakes/fake-room"
import { developmentGame, scarcePlentyGame } from "../fixtures/development-fixture"
import { purchaseGame } from "../fixtures/game-fixture"
import { discardGame, offerGame } from "../fixtures/room-fixture"
import { css } from "../harness/scene"
import { playTable, type TablePlay } from "../harness/table"

/** The sheet is up and named. The kit moves focus to it, which only a browser does: the room journeys see to that. */
const opensOn = (page: TablePlay["page"], id: string, name: string) =>
	Effect.gen(function* () {
		const sheet = css(`#${id}[role="dialog"]`)

		yield* page.expect(sheet).toHaveAttribute("data-open", "")
		yield* page.expect(sheet).toHaveAccessibleName(name)
	})

/** The text box that a card or its minus steps, and the arrow that does the same there. */
const stepOf = (id: string) => {
	const box = `${pipe(id, Str.replace(/^keep-/, "discard-"), Str.replace(/-less$/, ""))}-count`

	if (/^keep-|-less$/.test(id)) return Option.some({ box, key: "ArrowDown" })

	return /^(?:discard-(?!cards)|trade-(?:give|get)-)/.test(id)
		? Option.some({ box, key: "ArrowUp" })
		: Option.none()
}

/**
 * Presses each button in turn, by id. A resource's button is pressed once for
 * each card. A stepper's buttons listen for a real pointer, which the room
 * journeys have, so here their arrow keys are pressed.
 */
const press = (page: TablePlay["page"], ...ids: ReadonlyArray<string>) =>
	Effect.forEach(
		ids,
		id =>
			Option.match(stepOf(id), {
				onNone: () => page.click(css(`#${id}`)),
				onSome: ({ box, key }) => page.keydown(css(`#${box}`), key),
			}),
		{ concurrency: 1, discard: true },
	)

/** Right-clicks each button in turn, by id, or holds a finger on it. */
const rightClick = (
	page: TablePlay["page"],
	ids: ReadonlyArray<string>,
	pointerType: "mouse" | "touch" = "mouse",
) =>
	Effect.forEach(
		ids,
		id =>
			page.fire(css(`#${id}`), "contextmenu", {
				button: 2,
				x: 0,
				y: 0,
				shift: false,
				ctrl: false,
				alt: false,
				meta: false,
				pointerId: 1,
				pointerType,
			}),
		{ concurrency: 1, discard: true },
	)

const none = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

/** `viewer`'s tab of `game`, after `version` views, as the room numbers them. */
const tab = (game: Game, viewer: "A" | "B" | "C", version = 0): AppModel => {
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
	const all = css("#discard-cards")

	it("discards exactly the cards picked, and only once they match what the seat owes", () => {
		const { expected } = discarding(discardGame(), "B")

		return playTable(tab(discardGame(), "B"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* page.expect(all).toHaveAttribute("aria-disabled", "true")
				yield* press(page, "discard-lumber", "discard-lumber", "discard-wool", "discard-wool")
				yield* page.expect(all).toHaveText("Discard 4 of 5")
				yield* page.expect(all).toHaveAttribute("aria-disabled", "true")
				yield* press(page, "discard-grain", "discard-cards")

				expect(attempts()).toEqual([
					{ kind: "discard", expected, cards: { ...none, lumber: 2, wool: 2, grain: 1 } },
				])
			}),
		)
	})

	it("picks no more than the seat holds or owes, and puts a picked card back", () =>
		// Seat B holds two of each card and owes five.
		playTable(tab(discardGame(), "B"), ({ page }) =>
			Effect.gen(function* () {
				yield* press(page, "discard-lumber", "discard-lumber")
				yield* page.expect(css("#discard-lumber")).toHaveAttribute("aria-disabled", "true")
				yield* press(page, "discard-wool", "discard-wool", "discard-ore")
				yield* page.expect(css("#discard-grain")).toHaveAttribute("aria-disabled", "true")
				yield* page.expect(all).toHaveAttribute("aria-disabled", false)
				yield* press(page, "keep-lumber")
				yield* page.expect(all).toHaveAttribute("aria-disabled", "true")
				yield* page.expect(css("#discard-grain")).toHaveAttribute("aria-disabled", false)
			}),
		))

	it("takes a typed number of cards, up to what may be picked, and none for an empty box", () =>
		playTable(tab(discardGame(), "B"), ({ page }) =>
			Effect.gen(function* () {
				const box = css("#discard-lumber-count")

				yield* page.expect(box).toHaveAccessibleName("lumber")
				yield* page.type(box, "1")
				yield* page.expect(all).toHaveText("Discard 1 of 5")
				yield* page.type(box, "9")
				yield* page.expect(all).toHaveText("Discard 2 of 5")
				yield* page.type(box, "")
				yield* page.expect(all).toHaveText("Discard 0 of 5")
			}),
		))

	it("puts a picked card back on a right click, also where no more may be picked", () =>
		playTable(tab(discardGame(), "B"), ({ page }) =>
			Effect.gen(function* () {
				yield* press(page, "discard-lumber", "discard-lumber", "discard-wool")
				yield* page.expect(css("#discard-lumber")).toHaveAttribute("aria-disabled", "true")
				yield* rightClick(page, ["discard-lumber"])
				yield* page.expect(all).toHaveText("Discard 2 of 5")
				yield* rightClick(page, ["discard-wool"])
				yield* page.expect(css("#keep-wool")).toHaveCount(0)
				yield* page.expect(all).toHaveText("Discard 1 of 5")
			}),
		))

	it("keeps the draft and the token while another owing seat discards first", () => {
		const game = discardGame()
		const { expected } = discarding(game, "B")

		const others = accepted(game, {
			kind: "discard",
			expected: discarding(game, "C").expected,
			cards: { ...none, lumber: 2, wool: 2 },
		})

		return playTable(tab(game, "B"), ({ page, attempts, show }) =>
			Effect.gen(function* () {
				yield* press(page, "discard-lumber", "discard-lumber")
				show(tab(others, "B", 1))
				yield* page.expect(all).toHaveText("Discard 2 of 5")
				yield* press(page, "discard-wool", "discard-wool", "discard-grain", "discard-cards")
				expect(Array.map(attempts(), attempt => attempt.expected)).toEqual([expected])
			}),
		)
	})

	it("starts over for a discard under another token", () =>
		playTable(tab(discardGame(), "B"), ({ page, show }) =>
			Effect.gen(function* () {
				yield* press(page, "discard-lumber", "discard-lumber")
				// Seat C's token stands in for any other; a page never changes seats this way.
				show(tab(discardGame(), "C"))
				yield* page.expect(all).toHaveText(/^Discard 0 of /)
			}),
		))

	it("keeps the draft but disables it while an action awaits the room", () => {
		const model = tab(discardGame(), "B")

		return playTable(model, ({ page, show }) =>
			Effect.gen(function* () {
				yield* press(page, "discard-lumber", "discard-lumber")
				show({ ...model, pending: Option.some(1) })
				yield* page.expect(all).toHaveText("Discard 2 of 5")
				yield* page.expect(all).toHaveAttribute("aria-disabled", "true")
				yield* page.expect(css("#discard-wool")).toHaveAttribute("aria-disabled", "true")
				// The box keeps the focus, so it is not disabled.
				yield* page.expect(css("#discard-lumber-count")).toBeDisabled(false)
			}),
		)
	})
})

describe("trade builder", () => {
	const game = purchaseGame()
	const view = projectFor({ game, viewer: "A" })
	const expected = { generation: game.generation, revision: game.revision, seat: "A" as const }

	const exchange = Option.getOrThrow(
		// Abort the test if the fixture offers no exchange.
		Array.head(view.turn.kind === "actions" ? view.turn.maritime : []),
	)

	const pressing = (part: "give" | "get", cards: CardVector) =>
		Array.flatMap(
			Array.filter(Resource.literals, resource => cards[resource] > 0),
			(resource: Resource) => Array.makeBy(cards[resource], () => `trade-${part}-${resource}`),
		)

	const enterExchange = [
		...pressing("give", exchange.terms.give),
		...pressing("get", exchange.terms.receive),
	]

	it("sends a bank exchange, only once the cards are exactly the bank's rate", () =>
		playTable(tab(game, "A"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* press(page, "trade-open", ...Array.drop(enterExchange, 1))
				yield* page.expect(css("#trade-bank")).toHaveAttribute("aria-disabled", "true")
				yield* press(page, ...Array.take(enterExchange, 1), "trade-bank")
				expect(attempts()).toEqual([exchange])
			}),
		))

	it("stacks full sets of two resources into one exchange, and says what the bank gives", () => {
		const rates = view.turn.kind === "actions" ? view.turn.rates : none

		const terms = {
			give: { ...none, brick: rates.brick, ore: rates.ore },
			receive: { ...none, lumber: 2 },
		}

		const offer = css("#bank-offer")

		return playTable(tab(game, "A"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* press(page, "trade-open")
				yield* page.expect(offer).toHaveText(/^The bank takes full sets/)
				yield* press(page, ...pressing("give", terms.give))
				yield* page.expect(offer).toHaveText("The bank gives 2 cards for these.")
				yield* press(page, "trade-get-lumber")
				yield* page.expect(css("#trade-bank")).toHaveAttribute("aria-disabled", "true")
				yield* press(page, "trade-get-lumber", "trade-bank")
				expect(attempts()).toEqual([{ kind: "maritime", expected, terms }])
			}),
		)
	})

	it("offers the same terms to the table, once the builder is open", () =>
		playTable(tab(game, "A"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* page.expect(css("#trade-builder")).toHaveCount(0)
				yield* press(page, "trade-open")
				yield* opensOn(page, "trade-builder", "Trade")
				yield* press(page, "trade-give-brick")
				yield* page.expect(css("#trade-offer")).toHaveAttribute("aria-disabled", "true")
				yield* press(page, "trade-get-ore", "trade-get-ore", "trade-offer")

				expect(attempts()).toEqual([
					{
						kind: "propose-trade",
						expected,
						terms: { give: { ...none, brick: 1 }, receive: { ...none, ore: 2 } },
					},
				])
			}),
		))

	it("gives no more than the seat holds, never a card it also asks for, and takes cards back", () =>
		playTable(tab(game, "A"), ({ page }) =>
			Effect.gen(function* () {
				yield* press(
					page,
					"trade-open",
					...Array.makeBy(view.own.hand.brick, () => "trade-give-brick"),
				)
				yield* page.expect(css("#trade-give-brick")).toHaveAttribute("aria-disabled", "true")
				yield* page.expect(css("#trade-get-brick")).toHaveAttribute("aria-disabled", "true")
				yield* press(page, ...Array.makeBy(view.own.hand.brick, () => "trade-give-brick-less"))
				yield* page.expect(css("#trade-give-brick-less")).toHaveCount(0)
				yield* page.expect(css("#trade-get-brick")).toHaveAttribute("aria-disabled", false)
			}),
		))

	it("takes a card back from either side on a right click, and not on a long press", () =>
		playTable(tab(game, "A"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* press(page, "trade-open", "trade-give-brick", "trade-give-brick")
				yield* press(page, "trade-get-ore", "trade-get-ore")
				yield* rightClick(page, ["trade-give-brick", "trade-get-ore"])
				yield* rightClick(page, ["trade-give-brick"], "touch")
				yield* page.expectIgnored()
				yield* press(page, "trade-offer")

				expect(attempts()).toEqual([
					{
						kind: "propose-trade",
						expected,
						terms: { give: { ...none, brick: 1 }, receive: { ...none, ore: 1 } },
					},
				])
			}),
		))

	it("starts a respondent counter flipped from the offer and submits in the offeror's orientation", () => {
		const offered = offerGame()
		const { phase } = projectFor({ game: offered, viewer: "B" })

		// Abort the test if the fixture has no open offer.
		const offer = Option.getOrThrow(phase.kind === "actions" ? phase.offer : Option.none<never>())

		return playTable(tab(offered, "B"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* press(page, "trade-counter", "trade-get-wool", "trade-send-counter")

				expect(attempts()).toEqual([
					{
						kind: "respond-trade",
						expected: {
							generation: offered.generation,
							revision: offer.openedRevision,
							seat: "B",
						},
						response: {
							kind: "countered",
							terms: {
								give: { ...offer.terms.give, wool: offer.terms.give.wool + 1 },
								receive: offer.terms.receive,
							},
						},
					},
				])
			}),
		)
	})

	it("lets the offeror counter a seat's counteroffer to replace the open offer", () => {
		const offered = offerGame()
		const turnB = projectFor({ game: offered, viewer: "B" }).turn

		// Abort the test if seat B cannot counter.
		if (turnB.kind !== "responding") throw new Error("Expected responding")

		const countered = accepted(offered, {
			kind: "respond-trade",
			expected: Option.getOrThrow(turnB.counter),
			response: {
				kind: "countered",
				terms: { give: { ...none, brick: 2 }, receive: { ...none, ore: 1 } },
			},
		})

		const { phase } = projectFor({ game: countered, viewer: "A" })

		// Abort the test if the offer closed unexpectedly.
		const offer = Option.getOrThrow(phase.kind === "actions" ? phase.offer : Option.none<never>())

		return playTable(tab(countered, "A"), ({ page, attempts, focused }) =>
			Effect.gen(function* () {
				yield* press(page, "trade-counter-B", "trade-cancel")
				expect(focused()).toEqual(["trade-counter-B"])

				yield* press(
					page,
					"trade-counter-B",
					"trade-give-brick-less",
					"trade-give-lumber",
					"trade-offer",
				)

				expect(attempts()).toEqual([
					{
						kind: "propose-trade",
						expected: {
							generation: countered.generation,
							revision: offer.openedRevision,
							seat: "A",
						},
						terms: {
							give: { ...none, brick: 1, lumber: 1 },
							receive: { ...none, ore: 1 },
						},
					},
				])
			}),
		)
	})

	it("drops the draft on a newer view, which leaves a focused opener in place", () =>
		playTable(tab(game, "A"), ({ page, show }) =>
			Effect.gen(function* () {
				const opener = page.root.query(css("#trade-open"))

				show(tab(game, "A", 1))
				yield* page.expect(css("#trade-open")).toExist()
				// The same host element, so a focused opener keeps its focus.
				expect(page.root.query(css("#trade-open"))).toBe(opener)
				yield* press(page, "trade-open", "trade-give-brick")
				show(tab(game, "A", 2))
				yield* page.expect(css("#trade-builder")).toHaveCount(0)
				// The dropped draft does not come back.
				yield* press(page, "trade-open")
				yield* page.expect(css("#trade-give-brick-less")).toHaveCount(0)
			}),
		))

	it("keeps the draft when the room only rearms its clocks", () => {
		const model = tab(game, "A")

		return playTable(model, ({ page, show }) =>
			Effect.gen(function* () {
				yield* press(page, "trade-open", "trade-give-brick")
				show({ ...model, held: Option.map(model.held, held => ({ ...held, absent: ["C"] })) })
				yield* page.expect(css("#trade-give-brick-less")).toExist()
			}),
		)
	})
})

describe("card choice", () => {
	const game = developmentGame({ card: "monopoly", beforeRoll: false })
	const { turn } = projectFor({ game, viewer: "A" })
	const plays = turn.kind === "actions" ? turn.plays : []

	it("plays a monopoly on the resource pressed in the picker", () => {
		// Abort the test if the fixture offers no ore monopoly.
		const ore = Option.getOrThrow(
			Array.findFirst(plays, play => play.kind === "play-monopoly" && play.resource === "ore"),
		)

		return playTable(tab(game, "A"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* press(page, "card-monopoly", "play-monopoly")
				yield* page.expect(css("#card-reader")).toHaveCount(0)
				yield* opensOn(page, "card-choice", "Take every card of one kind")
				expect(attempts()).toEqual([])
				yield* press(page, "choose-ore")
				expect(attempts()).toEqual([ore])
			}),
		)
	})

	it("offers only the resources the bank holds", () =>
		playTable(tab(scarcePlentyGame(1), "A"), ({ page, attempts }) =>
			Effect.gen(function* () {
				yield* press(page, "card-year-of-plenty", "play-year-of-plenty")

				for (const resource of ["lumber", "wool", "grain", "brick"])
					yield* page.expect(css(`#choose-${resource}`)).toHaveAttribute("aria-disabled", "true")
				yield* press(page, "choose-ore")
				expect(Array.map(attempts(), ({ kind }) => kind)).toEqual(["play-year-of-plenty"])
			}),
		))

	it("takes two presses for the two cards of a year of plenty", () =>
		playTable(
			tab(developmentGame({ card: "year-of-plenty", beforeRoll: false }), "A"),
			({ page, attempts }) =>
				Effect.gen(function* () {
					yield* press(page, "card-year-of-plenty", "play-year-of-plenty", "choose-ore")
					expect(attempts()).toEqual([])
					yield* press(page, "choose-brick")
					expect(attempts()).toMatchObject([
						{ kind: "play-year-of-plenty", cards: { ...none, ore: 1, brick: 1 } },
					])
				}),
		))

	it("takes back the first card of a year of plenty on a right click", () =>
		playTable(
			tab(developmentGame({ card: "year-of-plenty", beforeRoll: false }), "A"),
			({ page, attempts }) =>
				Effect.gen(function* () {
					yield* press(page, "card-year-of-plenty", "play-year-of-plenty", "choose-ore")
					yield* rightClick(page, ["choose-ore"])
					yield* press(page, "choose-brick")
					expect(attempts()).toEqual([])
					yield* press(page, "choose-brick")
					expect(attempts()).toMatchObject([
						{ kind: "play-year-of-plenty", cards: { ...none, brick: 2 } },
					])
				}),
		))

	it("cancels without sending and returns focus to the opener", () =>
		playTable(tab(game, "A"), ({ page, attempts, focused }) =>
			Effect.gen(function* () {
				yield* press(page, "card-monopoly", "play-monopoly", "choose-cancel")
				yield* page.expect(css("#card-choice")).toHaveCount(0)
				expect(focused()).toEqual(["card-monopoly"])
				expect(attempts()).toEqual([])
			}),
		))

	it("drops the choice on a newer view", () =>
		playTable(tab(game, "A"), ({ page, show }) =>
			Effect.gen(function* () {
				yield* press(page, "card-monopoly", "play-monopoly")
				show(tab(game, "A", 1))
				yield* page.expect(css("#card-choice")).toHaveCount(0)
				yield* page.expect(css("#card-monopoly")).toExist()
			}),
		))

	it("disables playing, and not cancelling, while the tab may not send", () => {
		const model = tab(game, "A")

		return playTable(model, ({ page, show }) =>
			Effect.gen(function* () {
				yield* press(page, "card-monopoly", "play-monopoly")
				yield* page.expect(css("#choose-ore")).toHaveAttribute("aria-disabled", false)

				for (const blocked of [
					{ ...model, pending: Option.some(4) },
					{ ...model, connection: { kind: "waiting", epoch: 1, attempt: 1 } },
					{ ...model, connection: { kind: "connecting", epoch: 2, attempt: 1, seated: true } },
					{ ...model, connection: { kind: "unavailable" } },
					{ ...model, connection: { kind: "stopped", reason: "seat-unknown" } },
				] satisfies ReadonlyArray<AppModel>) {
					show(blocked)
					yield* page.expect(css("#choose-ore")).toHaveAttribute("aria-disabled", "true")
					yield* page.expect(css("#choose-cancel")).toHaveAttribute("aria-disabled", false)
				}
			}),
		)
	})

	const knights = developmentGame({ card: "knight", beforeRoll: false })
	const reader = css("#card-reader")

	it("opens what a card does before playing it, and closes back onto the card", () =>
		playTable(tab(knights, "A"), ({ page, attempts, focused }) =>
			Effect.gen(function* () {
				yield* press(page, "card-knight")
				yield* opensOn(page, "card-reader", "Knight")
				yield* page.expect(css("#card-rule")).toHaveText(developmentWords.knight.rule)
				expect(attempts()).toEqual([])
				yield* press(page, "card-close")
				yield* page.expect(reader).toHaveCount(0)
				expect(focused()).toEqual(["card-knight"])
				yield* press(page, "card-knight", "play-knight")
				expect(Array.map(attempts(), ({ kind }) => kind)).toEqual(["play-knight"])
			}),
		))

	it("explains a card bought this turn, with no way to play it yet", () => {
		const { turn } = projectFor({ game: purchaseGame(), viewer: "A" })

		// Abort the test if the fixture cannot buy a card.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		const bought = accepted(purchaseGame(), Option.getOrThrow(turn.buy))

		return playTable(tab(bought, "A"), ({ page }) =>
			Effect.gen(function* () {
				yield* press(page, "card-knight-new")
				yield* page.expect(reader).toExist()
				yield* page.expect(css("#play-knight")).toHaveCount(0)
			}),
		)
	})

	it("keeps a card open while the others play, and puts it back once this seat's turn changes", () => {
		const { turn } = projectFor({ game: knights, viewer: "A" })

		// Abort the test if the fixture cannot end its turn.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		const ended = accepted(knights, turn.endTurn)

		return playTable(tab(knights, "A"), ({ page, show }) =>
			Effect.gen(function* () {
				yield* press(page, "card-knight")
				show(tab(knights, "A", 1))
				yield* page.expect(reader).toExist()
				show(tab(ended, "A", 2))
				yield* page.expect(reader).toHaveCount(0)
				show(tab(knights, "A", 3))
				yield* page.expect(reader).toHaveCount(0)
			}),
		)
	})

	it("puts an open card back when a piece is chosen", () => {
		const model = tab(knights, "A")

		return playTable(model, ({ page, show }) =>
			Effect.gen(function* () {
				yield* press(page, "card-knight")
				show({ ...model, buildKind: Option.some("road") })
				yield* page.expect(reader).toHaveCount(0)
			}),
		)
	})

	it("reads a card but does not play it while an action awaits the room", () =>
		playTable({ ...tab(knights, "A"), pending: Option.some(4) }, ({ page }) =>
			Effect.gen(function* () {
				yield* press(page, "card-knight")
				yield* page.expect(css("#play-knight")).toHaveAttribute("aria-disabled", "true")
				yield* page.expect(css("#card-close")).toHaveAttribute("aria-disabled", false)
			}),
		))
})
