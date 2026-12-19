import type { SeatId } from "@settle/game-engine"
import { roomPaths, type View } from "@settle/protocol"
import { Array, Deferred, Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { afterEach, beforeEach, describe, expect, vi } from "vite-plus/test"
import { reply } from "../../test/fake-server"
import { code, origin, rollGame } from "../../test/room-fixture"
import { byId, happens, opens, openTab, play, refuses } from "../../test/room-play"

const lobby = (viewer: SeatId, claimed: ReadonlyArray<SeatId>): View => ({
	kind: "view",
	clocks: [],
	absent: [],
	bots: [],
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

	play("joins from an invite link, and waits in the lobby for the host", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const answer = yield* Deferred.make<Response>()

			yield* refuses(room.dial(0))
			room.replies.push(Deferred.await(answer))
			yield* tab.click("Join this room")
			yield* tab.expect(byId("join-room")).toHaveText("Joining…")
			expect(room.requests).toEqual([
				{ method: "POST", url: `${origin}/api/rooms/${code}/seats`, body: '{"seat":"B"}' },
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
})
