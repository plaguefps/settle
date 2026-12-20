import { inactiveClose } from "@settle/protocol"
import { byId } from "@settle/web/test/play"
import { Array, Clock, Effect, Option } from "effect"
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
	idlesOut,
	joinRoom,
	logged,
	marked,
	pace,
	passes,
	places,
	plain,
	play,
	reopens,
	sleeps,
	startAtSeatC,
	startPlaying,
	startSolo,
	status,
	staysPaused,
	storedRoom,
	untilShown,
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
			yield* A.page.expect(clock).toHaveText("Seat A to roll: 6 s left.")
			yield* A.page.expect(roll).toBeDisabled(false)
			yield* expectConverged(table, [A])
			yield* holds(table, { version: room.version })

			// The clock has exactly the six seconds it had when the tab closed.
			yield* passes(table, 5_999)
			yield* A.page.expect(logged("the room played roll for it")).toBeAbsent()
			yield* passes(table, 1)
			yield* A.page.expect(logged("Seat A's clock ran out; the room played roll for it.")).toExist()
		}),
	)

	play("closes the tab during a bot's turn, and the bot waits for them", table =>
		Effect.gen(function* () {
			const left = yield* startSolo(table)

			yield* places(left, "settlement")
			yield* places(left, "road")

			// Seat B has placed both pieces, and seat C's bot is 200 ms into its pause.
			yield* passes(table, 2 * pace + 200)
			yield* closes(left)

			const room = yield* staysPaused(table, "50 minutes")
			const A = yield* reopens(table, left)

			yield* A.page
				.expect(clock)
				.toHaveText("Seat C to place a settlement and road: the bot is playing.")
			yield* passes(table, pace - 201)
			yield* holds(table, { version: room.version })
			yield* passes(table, 1)
			yield* holds(table, { version: room.version + 1 })
			yield* A.page.expect(logged("Seat C placed a settlement")).toExist()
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
			yield* passes(table, pace)
			yield* holds(table, { version: version + 1 })
		}),
	)

	play("leaves a machine asleep, which never answers the room's inactivity close", table =>
		Effect.gen(function* () {
			const asleep = yield* startSolo(table)

			yield* sleeps(asleep)
			yield* passes(table, idlesOut)

			const room = yield* staysPaused(table, "50 minutes")

			expect(room).toMatchObject({ absent: ["A"], emptySince: Option.some(idlesOut) })

			const A = yield* reopens(table, asleep)

			yield* A.page.expect(clock).toHaveText("Seat A to place a settlement and road: 180 s left.")
			yield* expectConverged(table, [A])
		}),
	)

	play("idles until disconnected for inactivity, where the game stops until Join again", table =>
		Effect.gen(function* () {
			const A = yield* startSolo(table)

			yield* passes(table, idlesOut)
			expect(closed(A)).toEqual([Option.some(inactiveClose.code)])
			yield* A.page.expect(status).toHaveText(/otherwise the game waits for you\./)

			// The move due at that moment was made, and nothing after it.
			const room = yield* staysPaused(table, "50 minutes")

			expect(room).toMatchObject({ kind: "placing", absent: ["A"] })
			expect(dialed(A)).toHaveLength(1)

			yield* A.page.click(rejoin)
			yield* A.page.expect(status).toHaveText(/Connected\./)
			yield* A.page.expect(clock).toHaveText("Seat A to place a settlement and road: 180 s left.")
			yield* holds(table, { version: room.version, absent: [] })
			yield* places(A, "road")
			yield* A.page.expect(clock).toHaveText("Seat A to roll: 10 s left.")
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
			yield* A.page.click("Start game with 3 seats")
			yield* closes(A)

			// Seat A's first turn runs out without its player, and the bot places for it.
			yield* passes(table, 180_000 + pace)
			yield* B.page.expect(away("A")).toBeAbsent()
			yield* places(B, "settlement")
			yield* places(B, "road")
			yield* passes(table, 4 * pace)
			yield* places(B, "settlement")
			yield* places(B, "road")

			// So does its second. From then on the bot plays seat A, and its turn passes to seat B.
			yield* passes(table, 180_000 + pace)
			yield* B.page.expect(away("A")).toExist()
			yield* untilShown(table, B, roll)
			yield* B.page.expect(clock).toHaveText(/^Seat B to roll: 10 s left\./)

			yield* passes(table, "4 seconds")
			yield* closes(B)
			yield* staysPaused(table, "50 minutes")

			const back = yield* reopens(table, B)

			yield* back.page.expect(clock).toHaveText(/^Seat B to roll: 6 s left\./)
			yield* back.page.expect(away("A")).toExist()

			// Seat A's player comes back too, to a game that never waited for them.
			const again = yield* reopens(table, A)

			yield* again.page.expect(status).toHaveText(/Connected\./)
			yield* back.page.expect(logged("Seat A joined again.")).toExist()
			yield* expectConverged(table, [back, again])
		}),
	)
})

describe("a paused game", () => {
	play("is not resumed by an absent seat's tab reconnecting on its own", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startAtSeatC(table)

			// Seat C's connection drops, its second turn runs out, and the others leave, all before it redials.
			yield* passes(table, 180_000 + pace)
			yield* passes(table, 179_800)
			yield* drops(C)
			yield* passes(table, 250)
			yield* closes(A)
			yield* closes(B)

			const before = yield* storedRoom(table)

			expect(before).toMatchObject({ absent: ["C"], emptySince: Option.some(360_550) })
			yield* passes(table, 250)
			expect(Array.last(dialed(C))).toEqual(Option.some(plain(table)))
			expect(Array.last(closed(C))).toEqual(Option.some(Option.some(inactiveClose.code)))
			yield* holds(table, before)
			yield* staysPaused(table, "50 minutes")

			yield* C.page.click(rejoin)
			expect(Array.last(dialed(C))).toEqual(Option.some(marked(table)))
			yield* C.page.expect(status).toHaveText(/Connected\./)
			yield* holds(table, { absent: [], emptySince: Option.none() })
		}),
	)
})
