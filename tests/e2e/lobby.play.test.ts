import { removedClose } from "@settle/protocol"
import { byId } from "@settle/web/test/play"
import { Array, Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	addBot,
	clock,
	closed,
	createRoom,
	dialed,
	expectConverged,
	joinRoom,
	marked,
	passes,
	play,
	plain,
	received,
	status,
} from "./table"

const seats = Locator.attr("aria-label", "Seats")

const setup = byId("setup-status")

describe("a lobby", () => {
	play("seats three browsers, and the host starts the game for all of them", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)

			yield* A.page.expect(Locator.text("You are seat A, the host.")).toExist()

			const B = yield* joinRoom(table)
			const C = yield* joinRoom(table)

			// An invited browser holds no seat yet, so its first dial is refused before it opens.
			expect(dialed(A)).toEqual([plain(table)])
			expect(dialed(B)).toEqual([marked(table), marked(table)])
			expect(dialed(C)).toEqual([marked(table), marked(table)])

			yield* B.page.expect(Locator.text("You are seat B.")).toExist()
			yield* C.page.expect(Locator.text("You are seat C.")).toExist()

			for (const { page } of [A, B, C]) {
				yield* page.expect(status).toHaveText(/Connected\./)
				yield* page.expect(seats).toHaveText(/Seat C: taken.*Seat D: open/)
			}

			yield* expectConverged(table, [A, B, C])

			yield* A.page.click("Start game with 3 seats")
			yield* A.page.expect(setup).toHaveText(/Seat A .* Place a settlement/)
			yield* B.page.expect(setup).toHaveText(/Seat A .* is placing a settlement/)
			yield* C.page.expect(setup).toHaveText(/Seat A .* is placing a settlement/)

			for (const { page } of [A, B, C])
				yield* page.expect(clock).toHaveText("Seat A to place a settlement and road: 180 s left.")

			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("closes a removed seat for good, and gives it to the next browser that joins", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const removed = yield* joinRoom(table)
			const C = yield* joinRoom(table)

			yield* A.page.click(byId("remove-seat-B"))
			expect(closed(removed)).toEqual([Option.none(), Option.some(removedClose.code)])
			yield* removed.page.expect(status).toHaveText(/The host removed you from the room\./)
			yield* A.page.expect(seats).toHaveText(/Seat B: open/)
			yield* C.page.expect(seats).toHaveText(/Seat B: open/)

			const before = received(removed).length

			yield* passes(table, "60 seconds")
			expect(dialed(removed)).toHaveLength(2)

			const B = yield* joinRoom(table)

			yield* B.page.expect(Locator.text("You are seat B.")).toExist()
			yield* A.page.click("Start game with 3 seats")
			yield* B.page.expect(setup).toHaveText(/Seat A .* is placing a settlement/)
			yield* expectConverged(table, [A, B, C])

			expect(received(removed)).toHaveLength(before)
			yield* removed.page.expect(status).toHaveText(/Removed from the room\./)
		}),
	)

	play(
		"gives the bots' seats to friends once every seat is taken, and one back when its friend is removed",
		table =>
			Effect.gen(function* () {
				const A = yield* createRoom(table)
				const B = yield* joinRoom(table)

				yield* addBot(A)
				yield* addBot(A)
				yield* A.page.expect(byId("add-bot")).toBeDisabled()

				for (const { page } of [A, B])
					yield* page.expect(seats).toHaveText(/Seat B: taken.*Seat C: bot.*Seat D: bot/)

				const C = yield* joinRoom(table)

				yield* C.page.expect(Locator.text("You are seat C.")).toExist()

				for (const { page } of [A, B, C])
					yield* page.expect(seats).toHaveText(/Seat C: taken.*Seat D: bot/)

				const D = yield* joinRoom(table)
				const late = yield* joinRoom(table)

				yield* D.page.expect(Locator.text("You are seat D.")).toExist()
				yield* late.page.expect(status).toHaveText(/Every seat in this room is taken\./)
				yield* late.page.expect(seats).toBeAbsent()

				// Removing a friend gives the seat back to its bot, which the next friend replaces.
				yield* A.page.click(byId("remove-seat-C"))
				expect(closed(C)).toEqual([Option.none(), Option.some(removedClose.code)])
				yield* A.page.expect(seats).toHaveText(/Seat C: bot/)
				yield* late.page.click("Join this room")
				yield* late.page.expect(Locator.text("You are seat C.")).toExist()

				for (const { page } of [A, B, D, late])
					yield* page.expect(seats).toHaveText(/Seat C: taken.*Seat D: taken/)

				yield* expectConverged(table, [A, B, D, late])
			}),
	)

	play("opens a bot's seat for good when the host removes the bot", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)

			yield* addBot(A)
			yield* A.page.click(byId("remove-seat-B"))
			yield* A.page.expect(seats).toHaveText(/Seat B: open/)
			// No socket belonged to the bot, so removing it closes none.
			expect(Array.every(closed(A), Option.isNone)).toBe(true)

			const B = yield* joinRoom(table)

			yield* B.page.expect(Locator.text("You are seat B.")).toExist()

			// Seat B took no bot's place, so removing its player opens it.
			yield* A.page.click(byId("remove-seat-B"))
			yield* A.page.expect(seats).toHaveText(/Seat B: open/)
		}),
	)
})
