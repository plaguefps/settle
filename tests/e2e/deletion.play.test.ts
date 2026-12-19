import { byId } from "@settle/web/test/play"
import { Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	clock,
	closes,
	cleanup,
	createRoom,
	expectConverged,
	isGone,
	joinRoom,
	origin,
	pace,
	passes,
	play,
	reopens,
	startPlaying,
	status,
	staysPaused,
	type Tab,
	type Table,
} from "./table"

const roll = byId("roll")

/** The bots play, and `A` only rolls and ends its turns, until somebody has won. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
const playsOn = (table: Table, { page }: Tab) =>
	Effect.gen(function* () {
		const shown = (locator: Locator.Locator) => page.root.all(locator).length > 0

		for (let steps = 0; steps < 20_000; steps++) {
			if (shown(Locator.text("wins with"))) return

			if (shown(roll)) yield* page.click(roll)
			else if (shown(Locator.text("End turn"))) yield* page.click("End turn")
			else yield* passes(table, pace)
		}

		yield* page.expect(Locator.text("wins with")).toExist()
	})

/** Nobody is connected: the room stays for its hour, and its code then answers that there is no room. */
const isDeletedAfterAnHour = (table: Table) =>
	Effect.gen(function* () {
		yield* staysPaused(table, cleanup - 1)
		yield* passes(table, 1)
		yield* isGone(table)

		const late = yield* joinRoom(table)

		yield* late.page.expect(status).toHaveText(/This room does not exist\. Check the invite link\./)

		// Asking for it brought nothing back.
		yield* isGone(table)
	})

describe("a room nobody is connected to for an hour is deleted", () => {
	play("in the lobby", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)

			yield* closes(A)
			yield* isDeletedAfterAnHour(table)
		}),
	)

	play("during a game", table =>
		Effect.gen(function* () {
			const A = yield* startPlaying(table)

			yield* closes(A)
			yield* isDeletedAfterAnHour(table)
		}),
	)

	play("after a game", table =>
		Effect.gen(function* () {
			const A = yield* startPlaying(table)

			yield* playsOn(table, A)
			expect(table.room.alarm()).toEqual(Option.none())

			// A finished game stays for as long as somebody looks at it.
			yield* passes(table, "2 hours")
			yield* closes(A)
			yield* isDeletedAfterAnHour(table)
		}),
	)

	play("even when its creator never connected", table =>
		Effect.gen(function* () {
			const created = yield* Effect.promise(() =>
				table.room.fetch(
					new Request(`${origin}/api/rooms`, {
						method: "POST",
						headers: { origin, host: new URL(origin).host },
					}),
				),
			)

			expect(created.status).toBe(200)
			yield* staysPaused(table, cleanup - 1)
			yield* passes(table, 1)
			yield* isGone(table)
		}),
	)

	play(
		"but stays when its player returns after 59 minutes, with a new hour after they leave",
		table =>
			Effect.gen(function* () {
				const left = yield* startPlaying(table)

				yield* closes(left)
				yield* staysPaused(table, "59 minutes")

				// A late alarm of a clock that ran before the pause deletes nothing.
				yield* table.room.wake
				yield* staysPaused(table, 0)

				const A = yield* reopens(table, left)

				yield* passes(table, "9 seconds")
				yield* A.page.expect(clock).toHaveText("Seat A to roll: 1 s left.")
				yield* closes(A)
				yield* staysPaused(table, "59 minutes")

				const again = yield* reopens(table, left)

				yield* again.page.expect(clock).toHaveText("Seat A to roll: 1 s left.")
				yield* expectConverged(table, [again])
			}),
	)
})
