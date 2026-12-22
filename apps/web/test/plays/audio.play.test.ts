import type { DecisionClock, LastAction, RoomSnapshot } from "@settle/protocol"
import {
	attemptTurn,
	projectDraw,
	projectFor,
	resolveRoll,
	type Dice,
	type Game,
	type SeatId,
} from "@settle/game-engine"
import { Array, Effect, Option } from "effect"
import { describe, expect } from "vite-plus/test"
import { purchaseGame } from "../fixtures/game-fixture"
import { code, frameOf, rollGame } from "../fixtures/room-fixture"
import { byId, opens, openTab, passes, play, says } from "../harness/room-play"

const rollClock = (
	seats: ReadonlyArray<SeatId>,
	left: number,
	deadline = 1_000_000_000_000,
): DecisionClock => ({
	decision: "roll",
	seats,
	timer: { kind: "running", deadline, left },
})

type ViewWithInput = {
	readonly game: Game
	readonly viewer: SeatId
	readonly version: number
	readonly clocks: ReadonlyArray<DecisionClock>
	readonly action: Option.Option<LastAction>
}

const viewWith = ({ game, viewer, version, clocks, action }: ViewWithInput): RoomSnapshot => {
	const base = frameOf({ game, viewer, version })

	return {
		...base,
		clocks,
		stage: base.stage.kind === "playing" ? { ...base.stage, action } : base.stage,
	}
}

const rolledGame = (dice: Dice) => {
	const turn = projectFor({ game: rollGame, viewer: "A" }).turn

	if (turn.kind !== "awaiting-roll") throw new Error("Expected awaiting-roll")
	const result = attemptTurn({ game: rollGame, attempt: turn.roll })

	if (result.kind !== "accepted") throw new Error(result.reason.kind)
	const draw = projectDraw({ game: result.game })

	if (Option.isNone(draw) || draw.value.kind !== "roll-pending")
		throw new Error("Expected roll-pending")

	const resolved = resolveRoll({ game: result.game, request: draw.value.request, dice })

	if (resolved.kind !== "accepted") throw new Error(resolved.reason.kind)

	return resolved.game
}

const builtCityGame = () => {
	const game = purchaseGame()
	const turn = projectFor({ game, viewer: "A" }).turn

	if (turn.kind !== "actions") throw new Error("Expected actions")

	const build = Option.getOrThrow(
		Array.findFirst(turn.builds, attempt => attempt.target.kind === "city"),
	)

	const result = attemptTurn({ game, attempt: build })

	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return { before: game, after: result.game }
}

const muteToggle = byId("mute-toggle")

describe("audio cues and controls", () => {
	play("plays dice-roll and robber cues on incoming views, never on initial load", room =>
		Effect.gen(function* () {
			yield* openTab(Option.some(code))

			yield* opens(
				room.dial(0),
				viewWith({
					game: rollGame,
					viewer: "A",
					version: 7,
					clocks: [],
					action: Option.none(),
				}),
			)
			expect(room.sounds).toEqual([])

			yield* says(
				room.dial(0),
				viewWith({
					game: rolledGame([2, 5]),
					viewer: "A",
					version: 8,
					clocks: [],
					action: Option.some({
						seat: "A",
						kind: "roll",
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
					}),
				}),
			)
			expect(room.sounds).toEqual([
				{ kind: "play", sound: "dice-roll" },
				{ kind: "play", sound: "robber" },
			])
		}),
	)

	play("plays building-built when a piece is constructed", room =>
		Effect.gen(function* () {
			const { before, after } = builtCityGame()

			yield* openTab(Option.some(code))
			yield* opens(
				room.dial(0),
				viewWith({
					game: before,
					viewer: "A",
					version: 10,
					clocks: [],
					action: Option.none(),
				}),
			)
			expect(room.sounds).toEqual([])

			yield* says(
				room.dial(0),
				viewWith({
					game: after,
					viewer: "A",
					version: 11,
					clocks: [],
					action: Option.some({
						seat: "A",
						kind: "build",
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
					}),
				}),
			)
			expect(room.sounds).toEqual([{ kind: "play", sound: "building-built" }])
		}),
	)

	play("plays timer-ending once at <= 5s for the viewer's clock and stops it on a new view", room =>
		Effect.gen(function* () {
			yield* openTab(Option.some(code))

			yield* opens(
				room.dial(0),
				viewWith({
					game: rollGame,
					viewer: "A",
					version: 7,
					clocks: [rollClock(["A"], 10_000)],
					action: Option.none(),
				}),
			)

			// At 4s elapsed, 6s remain: no warning yet.
			yield* passes("4 seconds")
			expect(room.sounds).toEqual([])

			// At 5s elapsed, 5s remain: timer-ending plays once.
			yield* passes("1 second")
			expect(room.sounds).toEqual([{ kind: "play", sound: "timer-ending" }])

			// Further ticks while counting down do not replay timer-ending.
			yield* passes("2 seconds")
			expect(room.sounds).toEqual([{ kind: "play", sound: "timer-ending" }])

			// A new view arriving stops timer-ending before playing its cues.
			yield* says(
				room.dial(0),
				viewWith({
					game: rolledGame([2, 3]),
					viewer: "A",
					version: 8,
					clocks: [],
					action: Option.some({
						seat: "A",
						kind: "roll",
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
					}),
				}),
			)
			expect(room.sounds).toEqual([
				{ kind: "play", sound: "timer-ending" },
				{ kind: "stop", sound: "timer-ending" },
				{ kind: "play", sound: "dice-roll" },
			])
		}),
	)

	play("stops timer-ending when the viewer's clock resets or runs out", room =>
		Effect.gen(function* () {
			yield* openTab(Option.some(code))

			yield* opens(
				room.dial(0),
				viewWith({
					game: rollGame,
					viewer: "A",
					version: 7,
					clocks: [rollClock(["A"], 6_000)],
					action: Option.none(),
				}),
			)

			yield* passes("2 seconds")
			expect(room.sounds).toEqual([{ kind: "play", sound: "timer-ending" }])

			// Same version with a rearmed clock stops timer-ending.
			yield* says(
				room.dial(0),
				viewWith({
					game: rollGame,
					viewer: "A",
					version: 7,
					clocks: [rollClock(["A"], 10_000, 1_000_000_002_000)],
					action: Option.none(),
				}),
			)
			expect(room.sounds).toEqual([
				{ kind: "play", sound: "timer-ending" },
				{ kind: "stop", sound: "timer-ending" },
			])

			// Letting the rearmed clock count all the way to 0 plays then stops timer-ending.
			yield* passes("11 seconds")
			expect(room.sounds).toEqual([
				{ kind: "play", sound: "timer-ending" },
				{ kind: "stop", sound: "timer-ending" },
				{ kind: "play", sound: "timer-ending" },
				{ kind: "stop", sound: "timer-ending" },
			])
		}),
	)

	play("does not play timer-ending for another seat's clock", room =>
		Effect.gen(function* () {
			yield* openTab(Option.some(code))

			yield* opens(
				room.dial(0),
				viewWith({
					game: rollGame,
					viewer: "B",
					version: 7,
					clocks: [rollClock(["A"], 10_000)],
					action: Option.none(),
				}),
			)

			yield* passes("8 seconds")
			expect(room.sounds).toEqual([])
		}),
	)

	play("toggles mute from the header button and notifies AudioPlayer", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(
				room.dial(0),
				viewWith({
					game: rollGame,
					viewer: "A",
					version: 7,
					clocks: [],
					action: Option.none(),
				}),
			)

			yield* tab.expect(muteToggle).toHaveText("Mute")
			yield* tab.expect(muteToggle).toHaveAttribute("aria-pressed", "false")

			yield* tab.click(muteToggle)
			yield* tab.expect(muteToggle).toHaveText("Unmute")
			yield* tab.expect(muteToggle).toHaveAttribute("aria-pressed", "true")

			yield* tab.click(muteToggle)
			yield* tab.expect(muteToggle).toHaveText("Mute")
			yield* tab.expect(muteToggle).toHaveAttribute("aria-pressed", "false")

			expect(room.sounds).toEqual([
				{ kind: "mute", muted: true },
				{ kind: "mute", muted: false },
			])
		}),
	)
})
