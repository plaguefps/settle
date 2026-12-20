import { inactiveClose } from "@settle/protocol"
import { byId } from "@settle/web/test/play"
import { Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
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
	passes,
	places,
	plain,
	play,
	roll,
	startGame,
	startPlaying,
	status,
	type Table,
	untilShown,
} from "./table"

const rejoin = byId("rejoin-room")

const inactive = Option.some(inactiveClose.code)

/** Three seats placing, once seat A's placement clock has run out with nothing placed. */
const withoutSeatA = (table: Table) =>
	Effect.gen(function* () {
		const tabs = yield* startGame(table)

		yield* passes(table, 180_000)

		return tabs
	})

describe("a placement clock that runs out", () => {
	play("hands the seat to the bot, until its player joins again", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startGame(table)

			yield* passes(table, 179_999)
			yield* A.page.expect(status).toHaveText(/Connected\./)
			yield* B.page.expect(logged("Seat A placed")).toBeAbsent()

			yield* passes(table, 1)
			expect(closed(A)).toEqual([inactive])
			yield* A.page.expect(status).toHaveText(/Disconnected for inactivity\./)

			for (const { page } of [B, C]) {
				yield* page.expect(away("A")).toExist()
				yield* page.expect(logged("Seat A placed a settlement")).toExist()
				yield* page.expect(logged("Seat A ran out of time and is away.")).toExist()
			}

			yield* expectConverged(table, [B, C])

			// Half a second on the bot would place the road too. The player is back first.
			yield* passes(table, 200)
			yield* A.page.click(rejoin)
			expect(dialed(A)).toEqual([plain(table), marked(table)])
			expect(closed(A)).toEqual([inactive, Option.none()])

			for (const { page } of [A, B, C]) {
				yield* page.expect(status).toHaveText(/Connected\./)
				yield* page.expect(clock).toHaveText("Seat A to place a settlement and road: 180 s left.")
			}

			for (const { page } of [B, C]) yield* page.expect(logged("Seat A joined again.")).toExist()

			yield* passes(table, 179_000)
			yield* B.page.expect(logged("Seat A placed a road")).toBeAbsent()
			yield* places(A, "road")

			for (const { page } of [A, B, C]) {
				yield* page.expect(logged("Seat A placed a road")).toExist()
				yield* page.expect(clock).toHaveText("Seat B to place a settlement and road: 180 s left.")
			}

			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("is taken back by a Join again whose first dial fails", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* withoutSeatA(table)

			A.failNextDial()
			yield* A.page.click(rejoin)
			yield* A.page.expect(status).toHaveText(/Could not reach the room\./)
			yield* B.page.expect(away("A")).toExist()

			yield* passes(table, 500)
			expect(dialed(A)).toEqual([plain(table), marked(table), marked(table)])
			expect(closed(A)).toEqual([inactive, Option.none(), Option.none()])
			yield* A.page.expect(status).toHaveText(/Connected\./)

			for (const { page } of [B, C]) {
				yield* page.expect(logged("Seat A joined again.")).toExist()
				yield* page.expect(away("A")).toBeAbsent()
			}

			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("is not taken back by a tab that reconnects on its own", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startGame(table)

			yield* places(A, "settlement")
			yield* places(A, "road")

			// Seat B's connection drops just before its clock runs out, and returns just after.
			yield* passes(table, 179_800)
			yield* drops(B)
			yield* passes(table, 500)

			expect(dialed(B)).toEqual([marked(table), marked(table), plain(table)])
			expect(closed(B)).toEqual([Option.none(), Option.none(), inactive])
			yield* B.page.expect(status).toHaveText(/Disconnected for inactivity\./)

			yield* passes(table, "60 seconds")
			expect(dialed(B)).toHaveLength(3)

			for (const { page } of [A, C]) {
				yield* page.expect(away("B")).toExist()
				yield* page.expect(logged("joined again")).toBeAbsent()
			}

			yield* expectConverged(table, [A, C])

			yield* B.page.click(rejoin)
			yield* A.page.expect(logged("Seat B joined again.")).toExist()
			yield* expectConverged(table, [A, B, C])
		}),
	)
})

describe("a turn that runs out", () => {
	play(
		"leaves the player connected once, and disconnects them after a second one in a row",
		table =>
			Effect.gen(function* () {
				const A = yield* startPlaying(table)

				// The roll and the turn both run out, and the turn passes to a bot.
				yield* untilShown(table, A, Locator.inside(clock, Locator.text("Seat B")))
				yield* A.page.expect(status).toHaveText(/Connected\./)
				expect(closed(A)).toEqual([Option.none()])

				yield* untilShown(table, A, roll)
				yield* untilShown(table, A, rejoin)
				expect(closed(A)).toEqual([inactive])
				yield* A.page.expect(status).toHaveText(/Disconnected for inactivity\./)

				yield* A.page.click(rejoin)
				yield* A.page.expect(status).toHaveText(/Connected\./)
				yield* expectConverged(table, [A])
			}),
	)
})
