import { inactiveClose } from "@settle/protocol"
import { byId } from "@settle/web/test/harness/play"
import { Clock, Effect, Option } from "effect"
import { describe, expect } from "vite-plus/test"
import {
	addBot,
	away,
	breaks,
	clock,
	closed,
	closes,
	createRoom,
	dialed,
	drops,
	expectConverged,
	holds,
	joinRoom,
	logged,
	marked,
	namesAt,
	think,
	passes,
	places,
	plain,
	play,
	reopens,
	sleeps,
	startGame,
	startPlaying,
	startSolo,
	status,
	staysPaused,
	storedRoom,
	turn,
} from "./table"

const roll = byId("roll")

const rejoin = byId("rejoin-room")

describe("a player alone with two bots", () => {
	play("closes the tab on their own turn, and returns to the same turn and clock", table =>
		Effect.gen(function* () {
			const left = yield* startPlaying(table)

			yield* passes(table, "4 seconds")
			yield* closes(left)

			const room = yield* staysPaused(table, "50 minutes")
			const A = yield* reopens(table, left)

			yield* A.page.expect(status).toHaveText(/Connected\./)
			yield* A.page.expect(clock).toHaveText("6s")
			yield* A.page.expect(roll).toBeDisabled(false)
			yield* expectConverged(table, [A])
			yield* holds(table, { version: room.version })

			// The clock has exactly the six seconds it had when the tab closed.
			yield* passes(table, 5_999)
			yield* A.page.expect(logged("ran out of time")).toBeAbsent()
			yield* passes(table, 1)
			yield* A.page.expect(logged("(ran out of time)")).toHaveText(/^You rolled \d+ /)
		}),
	)

	play("closes the tab during a bot's turn, and the bot waits for them", table =>
		Effect.gen(function* () {
			const left = yield* startSolo(table)

			yield* places(left, "settlement")
			yield* places(left, "road")

			// Seat B has placed both pieces, and seat C's bot is 200 ms into its pause.
			yield* passes(table, 2 * think + 200)
			yield* closes(left)

			const room = yield* staysPaused(table, "50 minutes")
			const A = yield* reopens(table, left)

			yield* A.page.expect(turn).toHaveText("Orange is placing a settlement")
			yield* A.page.expect(clock).toHaveText("")
			yield* passes(table, think - 201)
			yield* holds(table, { version: room.version })
			yield* passes(table, 1)
			yield* holds(table, { version: room.version + 1 })
			yield* A.page.expect(logged("Orange placed a Settlement")).toExist()
			yield* expectConverged(table, [A])
		}),
	)

	play("loses the connection without a close, and the game waits", table =>
		Effect.gen(function* () {
			const A = yield* startSolo(table)

			yield* places(A, "settlement")
			yield* places(A, "road")
			yield* breaks(A)

			const { version } = yield* storedRoom(table)
			const now = yield* Clock.currentTimeMillis

			// The page reconnects by itself half a second later. Only then do the bots go on.
			yield* passes(table, 499)
			yield* holds(table, { version, emptySince: Option.some(now) })
			yield* passes(table, 1)
			yield* A.page.expect(status).toHaveText(/Connected\./)
			yield* holds(table, { version, emptySince: Option.none() })
			yield* passes(table, think)
			yield* holds(table, { version: version + 1 })
		}),
	)

	play("leaves a machine asleep, which never answers the room's inactivity close", table =>
		Effect.gen(function* () {
			const asleep = yield* startSolo(table)

			yield* sleeps(asleep)
			yield* passes(table, 180_000)

			const room = yield* staysPaused(table, "50 minutes")

			expect(room).toMatchObject({ absent: ["A"], emptySince: Option.some(180_000) })

			const A = yield* reopens(table, asleep)

			yield* A.page.expect(turn).toHaveText(/^Place a /)
			yield* A.page.expect(clock).toHaveText("180s")
			yield* expectConverged(table, [A])
		}),
	)

	play("idles until disconnected for inactivity, where the game stops until Join again", table =>
		Effect.gen(function* () {
			const A = yield* startSolo(table)

			yield* passes(table, 180_000)
			expect(closed(A)).toEqual([Option.some(inactiveClose.code)])
			yield* A.page.expect(status).toHaveText(/otherwise the game waits for you\./)

			// The move due at that moment was made, and nothing after it.
			const room = yield* staysPaused(table, "50 minutes")

			expect(room).toMatchObject({ kind: "placing", absent: ["A"] })
			expect(dialed(A)).toHaveLength(1)

			yield* A.page.click(rejoin)
			yield* A.page.expect(status).toHaveText(/Connected\./)
			yield* A.page.expect(turn).toHaveText(/^Place a /)
			yield* A.page.expect(clock).toHaveText("180s")
			yield* holds(table, { version: room.version, absent: [] })
			yield* places(A, "road")
			yield* passes(table, think)
			yield* A.page.expect(logged("Blue placed a Settlement")).toExist()
			yield* expectConverged(table, [A])
		}),
	)
})

describe("two players with a bot", () => {
	play("go on while one of them is connected, and pause once both have left", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const B = yield* joinRoom(table)

			yield* addBot(A)
			yield* A.page.click("Start game with 3 players")
			const names = yield* namesAt(table)
			yield* closes(A)

			// Seat A's clock runs out without its player, and the bot places for it.
			yield* passes(table, 180_000 + think)
			yield* B.page.expect(away("A")).toExist()
			yield* B.page.expect(turn).toHaveText("Place a settlement")
			yield* B.page.expect(clock).toHaveText("180s")

			yield* passes(table, "30 seconds")
			yield* closes(B)
			yield* staysPaused(table, "50 minutes")

			const back = yield* reopens(table, B)

			yield* back.page.expect(clock).toHaveText("150s")
			yield* back.page.expect(away("A")).toExist()

			// Seat A's player comes back too, to a game that never waited for them.
			const again = yield* reopens(table, A)

			yield* again.page.expect(status).toHaveText(/Connected\./)
			yield* back.page.expect(logged(`${names("A")} came back`)).toExist()
			yield* expectConverged(table, [back, again])
		}),
	)
})

describe("a paused game", () => {
	play("is not resumed by an absent seat's tab reconnecting on its own", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startGame(table)

			// Seat A's connection drops, its clock runs out, and the others leave, all before it redials.
			yield* passes(table, 179_800)
			yield* drops(A)
			yield* passes(table, 250)
			yield* closes(B)
			yield* closes(C)

			const before = yield* storedRoom(table)

			expect(before).toMatchObject({ absent: ["A"], emptySince: Option.some(180_050) })
			yield* passes(table, 250)
			expect(dialed(A)).toEqual([plain(table), plain(table)])
			expect(closed(A)).toEqual([Option.none(), Option.some(inactiveClose.code)])
			yield* holds(table, before)
			yield* staysPaused(table, "50 minutes")

			yield* A.page.click(rejoin)
			expect(dialed(A)).toEqual([plain(table), plain(table), marked(table)])
			yield* A.page.expect(status).toHaveText(/Connected\./)
			yield* holds(table, { absent: [], emptySince: Option.none() })
		}),
	)
})
