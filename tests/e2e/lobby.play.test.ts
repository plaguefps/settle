import { removedClose } from "@settle/protocol"
import { byId } from "@settle/web/test/harness/play"
import { Effect, Option } from "effect"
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
	turn,
} from "./table"

const seats = Locator.attr("aria-label", "Seats")

describe("a lobby", () => {
	play("seats three browsers, and the host starts the game for all of them", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)

			yield* A.page.expect(Locator.text("You are Red")).toExist()

			const B = yield* joinRoom(table)
			const C = yield* joinRoom(table)

			// An invited browser holds no seat yet, so its first dial is refused before it opens.
			expect(dialed(A)).toEqual([plain(table)])
			expect(dialed(B)).toEqual([marked(table), marked(table)])
			expect(dialed(C)).toEqual([marked(table), marked(table)])

			yield* B.page.expect(Locator.text("You are Blue")).toExist()
			yield* C.page.expect(Locator.text("You are Orange")).toExist()

			for (const { page } of [A, B, C]) {
				yield* page.expect(status).toHaveText(/Connected\./)
				yield* page.expect(seats).toHaveText(/Orange(?! bot).*Empty chair$/)
			}

			yield* expectConverged(table, [A, B, C])

			yield* A.page.click("Start game with 3 players")
			yield* A.page.expect(turn).toHaveText("Place a settlement")
			yield* B.page.expect(turn).toHaveText("Red is placing a settlement")
			yield* C.page.expect(turn).toHaveText("Red is placing a settlement")

			for (const { page } of [A, B, C]) yield* page.expect(clock).toHaveText("180s")

			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("plays the game by the rules the host chose, which every browser sees", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const B = yield* joinRoom(table)
			const C = yield* joinRoom(table)
			const rules = Locator.attr("aria-label", "Rules")

			yield* B.page.expect(rules).toHaveText(/10 points.*Hide bank cardsOff/)
			yield* A.page.click(byId("hide-bank-cards"))
			yield* A.page.click(byId("friendly-robber"))

			for (const { page } of [B, C])
				yield* page.expect(rules).toHaveText(/Friendly robberOn.*Hide bank cardsOn/)

			yield* A.page.click("Start game with 3 players")

			for (const { page } of [A, B, C])
				yield* page
					.expect(Locator.attr("aria-label", "Bank"))
					.toHaveText(/^(Bank)?lumbera thick pile[^\d?]*development cardsa thick pile/)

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
			yield* A.page.expect(seats).toHaveText(/Red.*Empty chair.*Orange/)
			yield* C.page.expect(seats).toHaveText(/Red.*Empty chair.*Orange/)

			const before = received(removed).length

			yield* passes(table, "60 seconds")
			expect(dialed(removed)).toHaveLength(2)

			const B = yield* joinRoom(table)

			yield* B.page.expect(Locator.text("You are Blue")).toExist()
			yield* A.page.click("Start game with 3 players")
			yield* B.page.expect(turn).toHaveText("Red is placing a settlement")
			yield* expectConverged(table, [A, B, C])

			expect(received(removed)).toHaveLength(before)
			yield* removed.page.expect(status).toHaveText(/Removed from the room\./)
		}),
	)

	play("refuses a browser once players and bots fill every seat, until a bot is removed", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const B = yield* joinRoom(table)

			yield* addBot(A)
			yield* addBot(A)
			yield* A.page.expect(byId("add-bot")).toBeAbsent()

			for (const { page } of [A, B])
				yield* page.expect(seats).toHaveText(/Blue(?! bot).*Orange bot.*White bot/)

			const late = yield* joinRoom(table)

			yield* late.page.expect(status).toHaveText(/Every seat in this room is taken\./)
			yield* late.page.expect(seats).toBeAbsent()

			// No socket belonged to the bot, so removing it closes none.
			yield* A.page.click(byId("remove-seat-C"))
			yield* late.page.click("Join this room")
			yield* late.page.expect(Locator.text("You are Orange")).toExist()
			expect(closed(B)).toEqual([Option.none(), Option.none()])

			for (const { page } of [A, B, late])
				yield* page.expect(seats).toHaveText(/Orange(?! bot).*White bot/)

			yield* expectConverged(table, [A, B, late])
		}),
	)
})
