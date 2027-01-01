import { idleClock } from "@settle/server/src/durable-objects/game-room/clock"
import { type RoomState } from "@settle/server/src/durable-objects/game-room/room-state"
import { victoryGame } from "@settle/web/test/fixtures/victory-fixture"
import { byId } from "@settle/web/test/harness/play"
import { Array, Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	closed,
	closes,
	createRoom,
	dialed,
	drops,
	expectConverged,
	holds,
	invitePath,
	joinRoom,
	namesAt,
	passes,
	plain,
	play,
	reopens,
	roomCode,
	storedRoom,
	type Tab,
	type Table,
	turn,
} from "./table"

const playAgain = byId("play-again")

const startButton = byId("start-game")

const named = (name: string) => Locator.text(`You are ${name}`)

/** The tabs hear of the room again, as after a short loss of the network. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
const reconnect = (table: Table, tabs: ReadonlyArray<Tab>) =>
	Effect.forEach(tabs, drops, { concurrency: 1 }).pipe(Effect.andThen(passes(table, "1 second")))

/** A game that seat A won, by the rules its host chose, with a signed-in player in seat B. */
const finishGame = (table: Table) =>
	Effect.gen(function* () {
		const A = yield* createRoom(table)
		const B = yield* table.openAs("Robin", invitePath(table))

		yield* B.page.click("Join this room")

		const C = yield* joinRoom(table)

		yield* A.page.click(byId("friendly-robber"))
		yield* A.page.click("Start game with 3 players")

		const room = yield* storedRoom(table)

		if (room.kind !== "placing") return expect.unreachable("The game did not start")
		const { kind: _kind, setup: _setup, ...rest } = room

		const finished: RoomState = {
			...rest,
			kind: "playing",
			version: room.version + 1,
			game: victoryGame(),
			action: Option.none(),
			clock: idleClock,
			next: Option.none(),
		}

		yield* table.room.wakeWith(finished)
		yield* reconnect(table, [A, B, C])

		return { A, B, C }
	})

describe("playing again", () => {
	play("takes every browser to the lobby of a new room, by the same names and rules", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* finishGame(table)
			const before = yield* namesAt(table)
			const old = roomCode(table)

			for (const { page } of [B, C]) {
				yield* page.expect(turn).toExist()
				yield* page.expect(playAgain).toBeAbsent()
			}

			yield* A.page.click(playAgain)
			yield* passes(table, "1 second")

			expect(roomCode(table)).not.toBe(old)
			yield* holds(table, { kind: "lobby" })

			const room = yield* storedRoom(table)
			const names = yield* namesAt(table)

			expect(room.settings.friendlyRobber).toBe(true)
			expect(room.seats).toHaveLength(3)
			expect(names("A")).toBe(before("A"))
			expect(new Set([names("B"), names("C")])).toEqual(new Set([before("B"), before("C")]))

			// The score that had the focus is gone.
			for (const { focused } of [A, B, C])
				expect(Array.last(focused)).toEqual(Option.some("status-banner"))

			for (const [tab, seat] of [
				[A, "A"],
				[B, "B"],
				[C, "C"],
			] as const) {
				expect(dialed(tab).at(-1)).toBe(plain(table))
				yield* tab.page.expect(named(before(seat))).toExist()
			}

			yield* expectConverged(table, [A, B, C])
			yield* A.page.click("Start game with 3 players")
			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("gives one browser one seat there, however many tabs it has", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* finishGame(table)
			const hostTab = yield* reopens(table, A)
			const guestTab = yield* reopens(table, C)

			yield* A.page.click(playAgain)
			yield* passes(table, "1 second")

			const room = yield* storedRoom(table)

			expect(room.seats).toHaveLength(3)
			yield* expectConverged(table, [A, B, C, hostTab, guestTab])
		}),
	)

	play("takes a player who was away along once they open the finished game again", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* finishGame(table)
			const names = yield* namesAt(table)
			const link = invitePath(table)

			yield* closes(C)
			yield* A.page.click(playAgain)
			yield* passes(table, "1 second")
			yield* A.page.expect(startButton).toHaveAttribute("aria-disabled", "true")

			const back = yield* table.openIn(C.browser, link)

			yield* passes(table, "1 second")
			yield* back.page.expect(named(names("C"))).toExist()
			yield* expectConverged(table, [A, B, back])
		}),
	)

	play("leaves a seat in the new room to the browser its player went on from", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* finishGame(table)
			const old = invitePath(table)

			yield* A.page.click(playAgain)
			yield* passes(table, "1 second")

			const phone = yield* table.openAs("Robin", invitePath(table))

			yield* phone.page.click("Join this room")
			yield* phone.page.expect(named("Robin")).toExist()
			yield* A.page.click("Start game with 3 players")

			const back = yield* table.openIn(B.browser, old)

			yield* passes(table, "1 second")
			yield* back.page.expect(byId("next-problem")).toHaveText(/playing there from another browser/)
			expect(closed(phone).at(-1)).toEqual(Option.none())
			yield* expectConverged(table, [A, phone, C])
		}),
	)
})
