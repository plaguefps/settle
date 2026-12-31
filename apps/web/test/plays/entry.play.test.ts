import type { SeatId } from "@settle/game-engine"
import {
	standardColors,
	ClientFrame,
	roomPaths,
	type RoomSnapshot,
	standardSettings,
} from "@settle/protocol"
import { Array, Deferred, Effect, Option, Schema } from "effect"
import { Locator } from "effect/ui/testing"
import { afterEach, beforeEach, describe, expect, vi } from "vite-plus/test"
import { reply } from "../fakes/fake-server"
import { code, origin, rollGame } from "../fixtures/room-fixture"
import { byId, happens, opens, openTab, play, refuses, says } from "../harness/room-play"

/** The host starts by the settings the page shows. */
const startFrame = (id: number) =>
	Schema.encodeSync(ClientFrame)({
		kind: "start",
		id,
		settings: Option.some(standardSettings),
	})

const lobby = (
	viewer: SeatId,
	claimed: ReadonlyArray<SeatId>,
	bots: ReadonlyArray<SeatId> = [],
): RoomSnapshot => ({
	kind: "snapshot",
	clocks: [],
	absent: [],
	bots,
	profiles: [],
	colors: standardColors,
	settings: standardSettings,
	blocked: [],
	version: 3,
	stage: {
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
			yield* tab.click("Start game with 3 players")
			expect(room.dial(0).state.sent).toEqual([startFrame(1)])
			yield* tab.expect(byId("start-game")).toHaveAttribute("aria-disabled", "true")
		}),
	)

	play("fills the room with bots, takes one out again, and starts", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const seats = Locator.attr("aria-label", "Seats")
			const add = byId("add-bot")

			const answers = (id: number, snapshot: RoomSnapshot) =>
				says(room.dial(0), { ...snapshot, version: 3 + id }, { kind: "accepted", id })

			yield* opens(room.dial(0), lobby("A", ["A"]))
			yield* tab.click(add)
			yield* tab.expect(add).toHaveAttribute("aria-disabled", "true")
			yield* answers(1, lobby("A", ["A", "B"], ["B"]))
			yield* tab.expect(seats).toHaveText(/Blue bot/)
			yield* tab.click(byId("remove-seat-B"))
			yield* answers(2, lobby("A", ["A"]))
			yield* tab.expect(seats).toHaveText(/^(?!.*Blue)/)
			yield* tab.click(add)
			yield* answers(3, lobby("A", ["A", "B"], ["B"]))
			yield* tab.click(add)
			yield* answers(4, lobby("A", ["A", "B", "C"], ["B", "C"]))
			yield* tab.click("Start game with 3 players")
			expect(room.dial(0).state.sent).toEqual([
				'{"kind":"add-bot","id":1}',
				'{"kind":"remove","id":2,"seat":"B"}',
				'{"kind":"add-bot","id":3}',
				'{"kind":"add-bot","id":4}',
				startFrame(5),
			])
		}),
	)

	play("joins from an invite link, and waits in the lobby for the host", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const answer = yield* Deferred.make<Response>()

			room.replies.push(reply(409, '{"kind":"no-seat"}'), Deferred.await(answer))
			yield* refuses(room.dial(0))
			yield* tab.click("Join this room")
			yield* tab.expect(byId("join-room")).toHaveText("Joining…")
			expect(room.requests).toEqual(
				Array.map([true, false], probe => ({
					method: "POST",
					url: `${origin}/api/rooms/${code}/seats`,
					body: `{"seat":"B","probe":${probe}}`,
				})),
			)
			expect(room.dialed()).toEqual([joinUrl])

			const claimed = yield* reply(200, `{"code":"${code}","seat":"C"}`)

			yield* happens(() => Deferred.doneUnsafe(answer, Effect.succeed(claimed)))
			expect(room.dialed()).toEqual([joinUrl, joinUrl])

			yield* opens(room.dial(1), lobby("C", ["A", "B", "C"]))
			yield* tab.expect(byId("status-banner")).toHaveText(/Connected\./)
			yield* tab.expect(byId("start-game")).toBeAbsent()
			yield* tab.expect(Locator.text("You are Orange")).toExist()
			expect(room.dial(1).state.sent).toEqual([])
			expect(replaced.mock.calls).toEqual([])
		}),
	)
})
