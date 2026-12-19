import { removedClose } from "@settle/protocol"
import { byId } from "@settle/web/test/play"
import { Array, Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	addBot,
	away,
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
	pace,
	passes,
	places,
	play,
	reopens,
	roll,
	startPlaying,
	status,
	storedRoom,
	type Tab,
	takesTurn,
	untilShown,
} from "./table"

const join = byId("join-room")

const removeB = byId("remove-seat-B")

const takenOver = "A player took over seat B from its bot."

const takenBack = "The bot took seat B back."

const logOf = ({ page }: Tab) =>
	Option.match(Option.fromUndefinedOr(page.root.model()), {
		onNone: () => [],
		onSome: ({ log }) => log,
	})

/** The own-hand ledger, which only the seat's own panel shows. */
const ownHand = Locator.inside(Locator.attr("data-slot", "seat-summaries"), Locator.tag("dl"))

describe("a game of one player and two bots", () => {
	play(
		"seats a friend in a bot's place until the host removes them, and again by the link",
		table =>
			Effect.gen(function* () {
				const A = yield* startPlaying(table)
				const { version } = yield* storedRoom(table)
				const before = logOf(A)
				const B = yield* joinRoom(table)

				// The whole table is there for the friend, with the bot's hand now theirs.
				yield* B.page.expect(status).toHaveText(/Connected\./)
				yield* B.page.expect(Locator.text("You are seat B")).toExist()
				yield* B.page.expect(logged("You play seat B in place of a bot.")).toExist()
				yield* B.page.expect(clock).toHaveText("Seat A to roll: 10 s left.")
				expect(B.page.root.all(ownHand)).toHaveLength(1)
				yield* B.page.expect(removeB).toBeAbsent()
				yield* A.page.expect(removeB).toBeDisabled(false)
				yield* A.page.expect(byId("remove-seat-C")).toBeAbsent()

				// The change of hands is one line of the ten-line log, and no new version of the game.
				expect(logOf(A)).toEqual(Array.takeRight([...before, takenOver], 10))
				yield* holds(table, { version })
				yield* expectConverged(table, [A, B])

				yield* takesTurn(A)
				yield* B.page.expect(clock).toHaveText("Seat B to roll: 10 s left.")
				yield* takesTurn(B)
				yield* A.page.expect(logged("Seat B ended turn. Seat C to roll.")).toExist()
				yield* untilShown(table, A, roll)
				yield* takesTurn(A)
				yield* B.page.expect(roll).toBeDisabled(false)

				// The friend is removed on their own turn, which the bot then plays.
				yield* passes(table, 2000)
				yield* A.page.click(removeB)
				expect(closed(B)).toEqual([Option.none(), Option.some(removedClose.code)])
				yield* B.page.expect(status).toHaveText(/The host removed you from the room\./)
				yield* A.page.expect(logged(takenBack)).toExist()
				yield* A.page.expect(removeB).toBeAbsent()
				yield* A.page.expect(clock).toHaveText("Seat B to roll: the bot is playing.")
				yield* passes(table, pace)
				yield* A.page.expect(logged("Seat B rolled")).toExist()
				yield* untilShown(table, A, roll)
				expect(dialed(B)).toHaveLength(2)

				// The same browser opens the link again. Its old cookie holds nothing now.
				const again = yield* reopens(table, B)

				yield* again.page.click(join)
				yield* again.page.expect(Locator.text("You are seat B")).toExist()
				yield* expectConverged(table, [A, again])
				yield* takesTurn(A)
				yield* again.page.expect(roll).toBeDisabled(false)
				yield* A.page.expect(clock).toHaveText("Seat B to roll: 10 s left.")
			}),
	)

	play("goes on for a friend who joins it while nobody is connected", table =>
		Effect.gen(function* () {
			const A = yield* startPlaying(table)

			yield* passes(table, "4 seconds")
			yield* closes(A)
			yield* passes(table, "50 minutes")

			const B = yield* joinRoom(table)

			yield* B.page.expect(clock).toHaveText("Seat A to roll: 6 s left.")
			yield* passes(table, "6 seconds")
			yield* B.page.expect(logged("Seat A's clock ran out; the room played roll for it.")).toExist()
			yield* expectConverged(table, [B])
		}),
	)

	play(
		"does not seat a friend again whom the host removed while their connection was down",
		table =>
			Effect.gen(function* () {
				const A = yield* startPlaying(table)
				const B = yield* joinRoom(table)

				yield* takesTurn(A)
				yield* drops(B)
				yield* A.page.click(removeB)

				// Three dials fail, and then one claim asks why, for a held seat only.
				yield* passes(table, "10 seconds")
				yield* B.page
					.expect(status)
					.toHaveText(/This browser no longer holds a seat in this room\./)
				const tries = dialed(B).length

				yield* passes(table, "60 seconds")
				expect(dialed(B)).toHaveLength(tries)
				expect(Array.filter(logOf(A), line => line === takenOver)).toHaveLength(0)

				const { seats } = yield* storedRoom(table)

				expect(Array.map(seats, ({ kind }) => kind)).toEqual(["player", "bot", "bot"])
			}),
	)

	play("gives an away friend's seat back to the bot, who is then away no more", table =>
		Effect.gen(function* () {
			const A = yield* startPlaying(table)
			const B = yield* joinRoom(table)

			yield* takesTurn(A)
			// Seat B's roll and its whole turn run out.
			yield* passes(table, "71 seconds")
			yield* B.page.expect(status).toHaveText(/Disconnected for inactivity\./)
			yield* A.page.expect(away("B")).toExist()
			yield* A.page.click(removeB)
			yield* A.page.expect(away("B")).toBeAbsent()
			yield* A.page.expect(logged(takenBack)).toExist()
			yield* A.page.expect(logged("Seat B joined again.")).toBeAbsent()
		}),
	)
})

describe("a game with one bot", () => {
	play("lets a friend wait out the bot's turn, and then take its seat", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const B = yield* joinRoom(table)

			yield* addBot(A)
			yield* A.page.click("Start game with 3 seats")

			for (const tab of [A, B]) {
				yield* places(tab, "settlement")
				yield* places(tab, "road")
			}

			// Seat C's bot places twice in a row, four pieces in two seconds.
			const before = yield* storedRoom(table)
			const C = yield* joinRoom(table)

			yield* C.page
				.expect(status)
				.toHaveText(/The only bot is taking its turn\. You join when it ends\./)
			yield* C.page.expect(join).toHaveText("Joining…")
			const refused = yield* storedRoom(table)

			expect(refused).toEqual(before)

			yield* passes(table, 4 * pace - 1)
			yield* C.page.expect(join).toBeDisabled()
			yield* passes(table, 1001)
			yield* C.page.expect(status).toHaveText("Connected.")
			yield* C.page.expect(Locator.text("You are seat C")).toExist()
			yield* C.page
				.expect(clock)
				.toHaveText(/Seat B to place a settlement and road: 1(79|80) s left\./)

			for (const { page } of [A, B])
				yield* page.expect(logged("A player took over seat C from its bot.")).toExist()

			yield* expectConverged(table, [A, B, C])
		}),
	)
})
