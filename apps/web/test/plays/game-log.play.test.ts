import type { LastAction, RoomSnapshot } from "@settle/protocol"
import {
	attemptTurn,
	type Game,
	projectDraw,
	projectFor,
	resolveRoll,
	type TurnAttempt,
} from "@settle/game-engine"
import { Array, Effect, Option, pipe } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import { purchaseGame } from "../fixtures/game-fixture"
import { code, frameOf, rollGame } from "../fixtures/room-fixture"
import { byId, opens, openTab, play, says } from "../harness/room-play"

const accepted = (game: Game, attempt: TurnAttempt) => {
	const result = attemptTurn({ game, attempt })

	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

/** Seat A's roll of a four, which pays it and seat C a brick each. */
const rolledFour = () => {
	const { turn } = projectFor({ game: rollGame, viewer: "A" })

	if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
	const asked = accepted(rollGame, turn.roll)
	const draw = Option.getOrThrow(projectDraw({ game: asked }))

	if (draw.kind !== "roll-pending") throw new Error("Expected a pending roll")
	const result = resolveRoll({ game: asked, request: draw.request, dice: [2, 2] })

	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

type SeenInput = {
	readonly game: Game
	readonly version: number
	readonly kind: Option.Option<LastAction["kind"]>
}

/** Seat A's view, where seat A plays as Plague, who has a picture. */
const seen = ({ game, version, kind }: SeenInput): RoomSnapshot => {
	const frame = frameOf({ game, viewer: "A", version })

	if (frame.stage.kind !== "playing") throw new Error("Expected play")

	return {
		...frame,
		profiles: [{ seat: "A", name: "Plague", avatar: Option.some("a1"), guest: false }],
		stage: {
			...frame.stage,
			action: Option.map(kind, kind => ({
				seat: "A",
				kind,
				auto: false,
				partner: Option.none(),
				resource: Option.none(),
				exchange: Option.none(),
			})),
		},
	}
}

const rows = Locator.inside(Locator.attr("data-slot", "game-log"), Locator.tag("li"))

/** The drawn line at `index`, newest first. */
const row = (index: number) =>
	Locator.make(`line ${index}`, root =>
		pipe(Locator.all(root, rows), Array.get(index), Option.toArray),
	)

const within = (index: number, inner: Locator.Locator) => Locator.inside(row(index), inner)

describe("the Game Log", () => {
	play("draws who did what, newest first, with the words the screen reader hears", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), seen({ game: rollGame, version: 7, kind: Option.none() }))
			yield* says(room.dial(0), seen({ game: rolledFour(), version: 8, kind: Option.some("roll") }))
			yield* tab.click(byId("game-log-open"))

			const spoken = [
				"Orange got 1 brick",
				"Plague got 1 brick",
				"Plague rolled 4",
				"You rejoined the game",
			]

			yield* tab.expect(rows).toHaveCount(spoken.length)

			for (const [index, line] of spoken.entries()) yield* tab.expect(row(index)).toHaveText(line)

			expect(
				Array.map(tab.root.all(Locator.inside(byId("game-log"), Locator.tag("p"))), Locator.textOf),
			).toEqual(spoken)

			// One card for the brick, beside the picture of the player who has one.
			yield* tab.expect(within(1, Locator.tag("img"))).toHaveCount(1)
			yield* tab.expect(within(1, Locator.attr("data-slot", "avatar"))).toHaveCount(1)
			yield* tab.expect(within(0, Locator.attr("data-slot", "avatar"))).toBeAbsent()
			// Two dice, of two pips each.
			yield* tab.expect(within(2, Locator.tag("i"))).toHaveCount(4)
		}),
	)

	play("draws the piece a line names", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const game = purchaseGame()
			const { turn } = projectFor({ game, viewer: "A" })

			if (turn.kind !== "actions") throw new Error("Expected actions")

			const city = Option.getOrThrow(
				Array.findFirst(turn.builds, ({ target }) => target.kind === "city"),
			)

			yield* opens(room.dial(0), seen({ game, version: 7, kind: Option.none() }))
			yield* says(
				room.dial(0),
				seen({ game: accepted(game, city), version: 8, kind: Option.some("build") }),
			)
			yield* tab.click(byId("game-log-open"))

			yield* tab.expect(row(0)).toHaveText("Plague built a City")
			yield* tab.expect(within(0, Locator.tag("svg"))).toHaveCount(1)
		}),
	)

	describe("pinned", () => {
		const list = Locator.attr("data-slot", "game-log")
		const pin = byId("game-log-pin")
		const volume = Locator.inside(byId("sound-open"), Locator.attr("data-slot", "volume"))

		play(
			"stays open through a move, closes by its tile, and is still pinned when it opens again",
			room =>
				Effect.gen(function* () {
					const tab = yield* openTab(Option.some(code))

					yield* opens(room.dial(0), seen({ game: rollGame, version: 7, kind: Option.none() }))
					yield* tab.click(byId("game-log-open"))
					yield* tab.expect(pin).toHaveAttribute("aria-pressed", "false")
					yield* tab.click(pin)
					yield* tab.expect(pin).toHaveAttribute("aria-pressed", "true")

					yield* says(
						room.dial(0),
						seen({ game: rolledFour(), version: 8, kind: Option.some("roll") }),
					)
					yield* tab.expect(list).toExist()

					yield* tab.click(byId("game-log-open"))
					yield* tab.expect(list).toBeAbsent()
					yield* tab.click(byId("game-log-open"))
					yield* tab.expect(pin).toHaveAttribute("aria-pressed", "true")
				}),
		)

		play("leaves the arrows to the volume", room =>
			Effect.gen(function* () {
				const tab = yield* openTab(Option.some(code))

				yield* opens(room.dial(0), seen({ game: rollGame, version: 7, kind: Option.none() }))
				yield* tab.click(byId("game-log-open"))
				yield* tab.click(pin)
				yield* tab.press("ArrowDown")
				yield* tab.expect(volume).toHaveText("70%")
			}),
		)
	})
})
