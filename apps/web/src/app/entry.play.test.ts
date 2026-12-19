import type { SeatId } from "@settle/game-engine"
import { roomPaths, type View } from "@settle/protocol"
import { Array, Deferred, Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { afterEach, beforeEach, describe, expect, vi } from "vite-plus/test"
import { reply } from "../../test/fake-server"
import { code, frameOf, origin, rollGame } from "../../test/room-fixture"
import { byId, happens, opens, openTab, passes, play, refuses, says } from "../../test/room-play"

const lobby = (
	viewer: SeatId,
	claimed: ReadonlyArray<SeatId>,
	bots: ReadonlyArray<SeatId> = [],
): View => ({
	kind: "view",
	clocks: [],
	absent: [],
	bots,
	overBots: [],
	version: 3,
	view: {
		kind: "lobby",
		viewer,
		host: "A",
		board: rollGame.board,
		seats: Array.map(["A", "B", "C", "D"] as const, id => ({ id, claimed: claimed.includes(id) })),
	},
})

const socketUrl = `ws://localhost:5199${roomPaths.socket(code)}`

const joinUrl = `ws://localhost:5199${roomPaths.join(code)}`

const historyState = { key: "entry" }

/** What the page put in the address bar, with the state it kept. */
const replaced = vi.fn<History["replaceState"]>()

beforeEach(() => {
	vi.stubGlobal("window", { history: { state: historyState, replaceState: replaced } })
})

afterEach(() => {
	vi.unstubAllGlobals()
	replaced.mockClear()
})

describe("entry", () => {
	play("creates a room, opens its lobby, and starts the game", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.none())
			const answer = yield* Deferred.make<Response>()

			expect(room.dialed()).toEqual([])
			room.replies.push(Deferred.await(answer))
			yield* tab.click(byId("create-room"))
			yield* tab.expect(byId("create-room")).toHaveText("Creating room…")
			expect(room.requests).toEqual([{ method: "POST", url: `${origin}/api/rooms`, body: "" }])

			const created = yield* reply(200, `{"code":"${code}","seat":"A"}`)

			yield* happens(() => Deferred.doneUnsafe(answer, Effect.succeed(created)))
			expect(replaced.mock.calls).toEqual([[historyState, "", `/r/${code}`]])
			expect(room.dialed()).toEqual([socketUrl])

			yield* opens(room.dial(0), lobby("A", ["A", "B", "C"]))
			yield* tab.expect(byId("invite-link")).toHaveValue(`${origin}/r/${code}`)
			yield* tab.click("Start game with 3 seats")
			expect(room.dial(0).state.sent).toEqual(['{"kind":"start","id":1}'])
			yield* tab.expect(byId("start-game")).toBeDisabled()
		}),
	)

	play("fills the room with bots, takes one out again, and starts", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const seats = Locator.attr("aria-label", "Seats")
			const add = byId("add-bot")

			const answers = (id: number, view: View) =>
				says(room.dial(0), { ...view, version: 3 + id }, { kind: "accepted", id })

			yield* opens(room.dial(0), lobby("A", ["A"]))
			yield* tab.click(add)
			yield* tab.expect(add).toBeDisabled()
			yield* answers(1, lobby("A", ["A", "B"], ["B"]))
			yield* tab.expect(seats).toHaveText(/Seat B: bot/)
			yield* tab.click(byId("remove-seat-B"))
			yield* answers(2, lobby("A", ["A"]))
			yield* tab.expect(seats).toHaveText(/Seat B: open/)
			yield* tab.click(add)
			yield* answers(3, lobby("A", ["A", "B"], ["B"]))
			yield* tab.click(add)
			yield* answers(4, lobby("A", ["A", "B", "C"], ["B", "C"]))
			yield* tab.click("Start game with 3 seats")
			expect(room.dial(0).state.sent).toEqual([
				'{"kind":"add-bot","id":1}',
				'{"kind":"remove","id":2,"seat":"B"}',
				'{"kind":"add-bot","id":3}',
				'{"kind":"add-bot","id":4}',
				'{"kind":"start","id":5}',
			])
		}),
	)

	play("joins from an invite link, and waits in the lobby for the host", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const answer = yield* Deferred.make<Response>()

			yield* refuses(room.dial(0))
			room.replies.push(Deferred.await(answer))
			yield* tab.click("Join this room")
			yield* tab.expect(byId("join-room")).toHaveText("Joining…")
			expect(room.requests).toEqual([
				{
					method: "POST",
					url: `${origin}/api/rooms/${code}/seats`,
					body: '{"seat":"B","heldOnly":false}',
				},
			])
			expect(room.dialed()).toEqual([joinUrl])

			const claimed = yield* reply(200, `{"code":"${code}","seat":"C"}`)

			yield* happens(() => Deferred.doneUnsafe(answer, Effect.succeed(claimed)))
			expect(room.dialed()).toEqual([joinUrl, joinUrl])

			yield* opens(room.dial(1), lobby("C", ["A", "B", "C"]))
			yield* tab.expect(byId("status-banner")).toHaveText(/Connected\./)
			yield* tab.expect(byId("start-game")).toBeAbsent()
			yield* tab.expect(Locator.text("You are seat C.")).toExist()
			expect(room.dial(1).state.sent).toEqual([])
			expect(replaced.mock.calls).toEqual([])
		}),
	)

	play("waits out the only bot's turn, claiming once a second until it has the seat", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const join = byId("join-room")
			const banner = byId("status-banner")
			const onTurn = reply(409, '{"kind":"bot-turn"}')

			yield* refuses(room.dial(0))
			room.replies.push(onTurn, onTurn)
			yield* tab.click("Join this room")

			const waits = Effect.gen(function* () {
				yield* tab
					.expect(banner)
					.toHaveText(/The only bot is taking its turn\. You join when it ends\./)
				yield* tab.expect(join).toHaveText("Joining…")
				yield* tab.expect(join).toBeDisabled()
			})

			yield* waits
			yield* passes(999)
			expect(room.requests).toHaveLength(1)
			yield* passes(1)
			expect(room.requests).toHaveLength(2)
			yield* waits

			room.replies.push(reply(200, `{"code":"${code}","seat":"B"}`))
			yield* passes(1000)
			expect(room.requests).toHaveLength(3)
			expect(room.dialed()).toEqual([joinUrl, joinUrl])

			// A game under way: its board, this seat's own hand, and who it took the seat from.
			yield* opens(room.dial(1), {
				...frameOf({ game: rollGame, viewer: "B", version: 40 }),
				overBots: ["B"],
			})
			yield* tab.expect(banner).toHaveText("Connected.")
			yield* tab.expect(Locator.text("You play seat B in place of a bot.")).toExist()
			yield* passes(5000)
			expect(room.requests).toHaveLength(3)
		}),
	)

	play("stops waiting for the bot's turn at any other answer", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* refuses(room.dial(0))
			room.replies.push(reply(409, '{"kind":"bot-turn"}'), reply(409, '{"kind":"started"}'))
			yield* tab.click("Join this room")
			yield* passes(1000)
			yield* tab.expect(byId("status-banner")).toHaveText(/This game has no seat left to join\./)
			yield* tab.expect(byId("join-room")).toHaveText("Join this room")
			yield* tab.expect(byId("join-room")).toBeDisabled(false)
			yield* passes(5000)
			expect(room.requests).toHaveLength(2)
			expect(room.dialed()).toEqual([joinUrl])
		}),
	)
})
