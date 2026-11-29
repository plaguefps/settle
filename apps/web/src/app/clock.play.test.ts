import type { DecisionClock } from "@settle/protocol"
import { Effect, Option } from "effect"
import { describe, expect } from "vite-plus/test"
import { code, frameOf, rollGame } from "../../test/online-fixture"
import { byId, opens, openTab, passes, play, says } from "../../test/room-play"

// A wall clock far from the tab's: the count comes from `left`.
const roll = (left: number, deadline = 1_000_000_000_000): DecisionClock => ({
	decision: "roll",
	seats: ["A"],
	timer: { kind: "running", deadline, left },
})

const view = (version: number, clocks: ReadonlyArray<DecisionClock>) => ({
	...frameOf({ game: rollGame, viewer: "A", version }),
	clocks,
})

const clock = byId("clock-status")

describe("countdown", () => {
	play("counts down with the clock, and starts again with a newer view", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), view(7, [roll(10_000)]))
			yield* tab.expect(clock).toHaveText("Seat A to roll: 10 s left.")
			yield* passes("3 seconds")
			yield* tab.expect(clock).toHaveText("Seat A to roll: 7 s left.")

			yield* says(room.dial(0), view(8, [roll(10_000)]))
			yield* tab.expect(clock).toHaveText("Seat A to roll: 10 s left.")
			yield* passes("2 seconds")
			yield* tab.expect(clock).toHaveText("Seat A to roll: 8 s left.")
			yield* passes("60 seconds")
			yield* tab.expect(clock).toHaveText("Seat A to roll: 0 s left.")
		}),
	)

	play("starts again when the room rearms the clock without a newer view", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), view(7, [roll(10_000)]))
			yield* passes("4 seconds")
			yield* tab.expect(clock).toHaveText("Seat A to roll: 6 s left.")

			yield* says(room.dial(0), view(7, [roll(10_000, 1_000_000_004_000)]))
			yield* tab.expect(clock).toHaveText("Seat A to roll: 10 s left.")
			yield* passes("3 seconds")
			yield* tab.expect(clock).toHaveText("Seat A to roll: 7 s left.")
		}),
	)

	play("stops ticking once no clock runs", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const logged = () => tab.root.log().length

			yield* opens(room.dial(0), view(7, [roll(60_000)]))
			// Past the one timer that outlasts an open socket.
			yield* passes("5 seconds")

			const ticking = logged()

			yield* passes("10 seconds")
			expect(logged()).toBeGreaterThan(ticking)

			yield* says(
				room.dial(0),
				view(8, [{ decision: "roll", seats: ["A"], timer: { kind: "paused", left: 60_000 } }]),
			)
			yield* tab.expect(clock).toHaveText("Seat A to roll: 60 s left, paused.")

			const idle = logged()

			yield* passes("60 seconds")
			expect(logged()).toBe(idle)
			yield* tab.expect(clock).toHaveText("Seat A to roll: 60 s left, paused.")
		}),
	)
})
