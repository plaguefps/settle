import { inactiveClose } from "@settle/protocol"
import { byId } from "@settle/web/test/play"
import { Array, Effect, Option } from "effect"
import { describe, expect } from "vite-plus/test"
import {
	away,
	clock,
	closed,
	dialed,
	drops,
	expectConverged,
	logged,
	marked,
	pace,
	passes,
	places,
	plain,
	play,
	startAtSeatC,
	status,
	type Table,
	turn,
} from "./table"

const rejoin = byId("rejoin-room")

const inactive = Option.some(inactiveClose.code)

/** Seat C does nothing, so the room places for it, until its second turn has run out too. */
const withoutSeatC = (table: Table) =>
	Effect.gen(function* () {
		const tabs = yield* startAtSeatC(table)

		yield* passes(table, 180_000 + pace)
		yield* passes(table, 180_000)

		return tabs
	})

describe("a player who does nothing", () => {
	play(
		"stays at the table after one turn, and is replaced after two until they join again",
		table =>
			Effect.gen(function* () {
				const { A, B, C } = yield* startAtSeatC(table)
				const still = closed(C)

				yield* passes(table, 179_999)
				yield* B.page.expect(logged("Seat C built")).toBeAbsent()
				yield* passes(table, 1 + pace)

				// The room placed for seat C, whose second turn now runs on a fresh clock.
				expect(closed(C)).toEqual(still)

				for (const { page } of [A, B, C]) {
					yield* page.expect(status).toHaveText(/Connected\./)
					yield* page.expect(away("C")).toBeAbsent()
					yield* page.expect(clock).toHaveText("180s")
				}

				for (const { page } of [A, B]) {
					yield* page.expect(logged("Seat C built a road")).toExist()
					yield* page.expect(turn).toHaveText("Seat C is placing a settlement")
				}

				yield* C.page.expect(logged("You built a road")).toExist()
				yield* C.page.expect(turn).toHaveText("Place a settlement")

				yield* passes(table, 180_000)
				expect(Array.last(closed(C))).toEqual(Option.some(inactive))
				yield* C.page.expect(status).toHaveText(/Disconnected for inactivity\./)

				for (const { page } of [A, B]) {
					yield* page.expect(away("C")).toExist()
					yield* page.expect(logged("Seat C became inactive; a bot plays for now")).toExist()
				}

				yield* expectConverged(table, [A, B])

				// Half a second on the bot would place the road too. The player is back first.
				yield* passes(table, 200)
				yield* C.page.click(rejoin)
				expect(Array.last(dialed(C))).toEqual(Option.some(marked(table)))

				for (const { page } of [A, B, C]) {
					yield* page.expect(status).toHaveText(/Connected\./)
					yield* page.expect(clock).toHaveText("180s")
				}

				for (const { page } of [A, B]) yield* page.expect(logged("Seat C came back")).toExist()

				yield* passes(table, 179_000)
				yield* places(C, "road")

				yield* B.page.expect(turn).toHaveText("Place a settlement")

				for (const { page } of [A, B, C]) yield* page.expect(clock).toHaveText("180s")

				yield* expectConverged(table, [A, B, C])
			}),
	)

	play("is taken back by a Join again whose first dial fails", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* withoutSeatC(table)
			const before = dialed(C).length

			C.failNextDial()
			yield* C.page.click(rejoin)
			yield* C.page.expect(status).toHaveText(/Could not reach the room\./)
			yield* B.page.expect(away("C")).toExist()

			yield* passes(table, 500)
			expect(dialed(C).slice(before)).toEqual([marked(table), marked(table)])
			yield* C.page.expect(status).toHaveText(/Connected\./)

			for (const { page } of [A, B]) {
				yield* page.expect(logged("Seat C came back")).toExist()
				yield* page.expect(away("C")).toBeAbsent()
			}

			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("is not taken back by a tab that reconnects on its own", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startAtSeatC(table)

			// Seat C's connection drops just before its second turn runs out, and returns just after.
			yield* passes(table, 180_000 + pace)
			yield* passes(table, 179_800)
			yield* drops(C)
			yield* passes(table, 500)

			expect(Array.last(dialed(C))).toEqual(Option.some(plain(table)))
			expect(Array.last(closed(C))).toEqual(Option.some(inactive))
			yield* C.page.expect(status).toHaveText(/Disconnected for inactivity\./)

			const dials = dialed(C).length

			yield* passes(table, "60 seconds")
			expect(dialed(C)).toHaveLength(dials)

			for (const { page } of [A, B]) {
				yield* page.expect(away("C")).toExist()
				yield* page.expect(logged("came back")).toBeAbsent()
			}

			yield* expectConverged(table, [A, B])

			yield* C.page.click(rejoin)
			yield* A.page.expect(logged("Seat C came back")).toExist()
			yield* expectConverged(table, [A, B, C])
		}),
	)
})
