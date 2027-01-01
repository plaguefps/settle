import type { SeatId } from "@settle/game-engine"
import { roomPaths } from "@settle/protocol"
import { Array, Deferred, Effect, Option } from "effect"
import { afterEach, describe, expect, vi } from "vite-plus/test"
import { reply } from "../fakes/fake-server"
import { purchaseGame } from "../fixtures/game-fixture"
import { code, frameOf, origin, rollGame } from "../fixtures/room-fixture"
import { victoryGame } from "../fixtures/victory-fixture"
import {
	byId,
	drops,
	happens,
	opens,
	openTab,
	passes,
	play,
	refuses,
	says,
	type ScriptedRoom,
} from "../harness/room-play"

const plain = `ws://localhost:5199${roomPaths.socket(code)}`

const marked = `ws://localhost:5199${roomPaths.join(code)}`

/** Seat A to roll, as the room sends it. */
const toRoll = (version: number) => frameOf({ game: rollGame, viewer: "A", version })

/** A later view, where seat A has rolled, so no Roll button shows. */
const rolled = (version: number) => frameOf({ game: purchaseGame(), viewer: "A", version })

const status = byId("status-banner")

/** A tab that loaded the room's page and holds seat A's view. */
const seatedTab = (room: ScriptedRoom) =>
	Effect.gen(function* () {
		const tab = yield* openTab(Option.some(code))

		yield* opens(room.dial(0), toRoll(7))

		return tab
	})

type DialsAfterInput = { readonly room: ScriptedRoom; readonly millis: number }

/** Lets `millis` pass, and checks that the tab dials once, at the very end of it. */
const dialsAfter = ({ room, millis }: DialsAfterInput) =>
	Effect.gen(function* () {
		const before = room.dialed().length

		yield* passes(millis - 1)
		expect(room.dialed()).toHaveLength(before)
		yield* passes(1)
		expect(room.dialed()).toHaveLength(before + 1)
	})

/** The room closes the tab's socket because its seat's turn clock ran out. */
const closesInactive = (room: ScriptedRoom, index: number) =>
	happens(() => room.dial(index).closeFromRoom(4002, "inactive"))

describe("reconnect", () => {
	play("backs off from 500 ms, and starts over once a socket has held for 5 s", room =>
		Effect.gen(function* () {
			const tab = yield* seatedTab(room)

			yield* drops(room.dial(0))
			yield* tab.expect(status).toHaveText(/Connection lost\. Reconnecting\./)
			yield* dialsAfter({ room, millis: 500 })
			yield* refuses(room.dial(1))
			yield* dialsAfter({ room, millis: 1000 })

			// A socket that drops sooner than that does not start the backoff over.
			yield* opens(room.dial(2), toRoll(7))
			yield* passes(4999)
			yield* drops(room.dial(2))
			yield* dialsAfter({ room, millis: 2000 })

			yield* opens(room.dial(3), toRoll(7))
			yield* passes(5000)
			yield* drops(room.dial(3))
			yield* dialsAfter({ room, millis: 500 })

			yield* opens(room.dial(4), toRoll(7))
			yield* tab.expect(status).toHaveText(/Connected\./)
		}),
	)

	play("gives up on a half-open socket after 10 s, and neither resends nor hears it again", room =>
		Effect.gen(function* () {
			const tab = yield* seatedTab(room)

			yield* tab.click(byId("roll"))
			expect(room.dial(0).state.sent).toHaveLength(1)
			yield* passes(9999)
			expect(room.dial(0).state.closedWith).toEqual(Option.none())
			yield* passes(1)
			expect(room.dial(0).state.closedWith).toEqual(Option.some(1000))
			yield* tab.expect(status).toHaveText(/The room did not answer within 10 seconds\./)

			yield* dialsAfter({ room, millis: 500 })
			yield* opens(room.dial(1), toRoll(7))
			yield* says(room.dial(0), rolled(99))
			yield* tab.expect(byId("roll")).toHaveAttribute("aria-disabled", false)
			expect(room.dial(1).state.sent).toEqual([])

			// The player acts again on the new socket.
			yield* tab.click(byId("roll"))
			expect(room.dial(1).state.sent).toHaveLength(1)
			expect(room.dial(0).state.sent).toHaveLength(1)
		}),
	)

	play("gives up on a dial that hangs for 10 s, and ignores it opening late", room =>
		Effect.gen(function* () {
			const tab = yield* seatedTab(room)

			yield* drops(room.dial(0))
			yield* dialsAfter({ room, millis: 500 })
			yield* passes(9999)
			yield* tab.expect(status).toHaveText(/Reconnecting to the room \(attempt 1\)\./)
			yield* passes(1)
			yield* tab.expect(status).toHaveText(/Connection lost\. Retrying \(attempt 2\)\./)

			yield* opens(room.dial(1), rolled(99))
			yield* tab.expect(status).toHaveText(/Connection lost\. Retrying \(attempt 2\)\./)
			yield* tab.expect(byId("roll")).toHaveAttribute("aria-disabled", "true")

			yield* dialsAfter({ room, millis: 1000 })
			yield* opens(room.dial(2), toRoll(7))
			yield* tab.expect(status).toHaveText(/Connected\./)
			yield* tab.expect(byId("roll")).toHaveAttribute("aria-disabled", false)
		}),
	)
})

describe("join marker", () => {
	play("an inactive tab waits for Join again, which is marked, and a later drop is not", room =>
		Effect.gen(function* () {
			const tab = yield* seatedTab(room)

			yield* closesInactive(room, 0)
			yield* tab.expect(status).toHaveText(/Disconnected for inactivity\./)
			yield* passes("60 seconds")
			expect(room.dialed()).toEqual([marked])

			yield* tab.click(byId("rejoin-room"))
			expect(room.requests).toEqual([])
			expect(room.dialed()).toEqual([marked, marked])

			yield* opens(room.dial(1), toRoll(8))
			yield* tab.expect(status).toHaveText(/Connected\./)
			expect(room.dial(1).state.closedWith).toEqual(Option.none())
			yield* drops(room.dial(1))
			yield* dialsAfter({ room, millis: 500 })
			expect(room.dialed()).toEqual([marked, marked, plain])

			// The room closes an absent seat's unmarked socket; only the player takes the seat back.
			yield* opens(room.dial(2))
			yield* closesInactive(room, 2)
			yield* passes("60 seconds")
			expect(room.dialed()).toHaveLength(3)
		}),
	)

	play("survives a Join again whose first dials fail", room =>
		Effect.gen(function* () {
			const tab = yield* seatedTab(room)

			yield* closesInactive(room, 0)
			yield* tab.click(byId("rejoin-room"))
			yield* refuses(room.dial(1))
			yield* dialsAfter({ room, millis: 500 })
			expect(room.dialed()).toEqual([marked, marked, marked])

			yield* refuses(room.dial(2))
			yield* tab.click(byId("reconnect"))
			expect(room.dialed()).toEqual([marked, marked, marked, marked])

			yield* opens(room.dial(3), toRoll(8))
			expect(room.dial(3).state.closedWith).toEqual(Option.none())
			yield* drops(room.dial(3))
			yield* tab.click(byId("reconnect"))
			expect(room.dialed()).toEqual([marked, marked, marked, marked, plain])
		}),
	)

	play("survives a page load whose first dials fail", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			// The browser cannot tell a lost dial from a missing seat cookie, so the tab asks the room.
			room.replies.push(reply(200, `{"code":"${code}","seat":"A"}`))
			yield* refuses(room.dial(0))
			expect(Array.map(room.requests, ({ body }) => body)).toEqual(['{"seat":"B","probe":true}'])
			yield* refuses(room.dial(1))
			yield* dialsAfter({ room, millis: 500 })
			expect(room.dialed()).toEqual([marked, marked, marked])

			yield* opens(room.dial(2), toRoll(7))
			yield* tab.expect(byId("join-room")).toBeAbsent()
			yield* tab.expect(byId("roll")).toExist()
			yield* passes("5 seconds")
			yield* drops(room.dial(2))
			yield* dialsAfter({ room, millis: 500 })
			expect(room.dialed()).toEqual([marked, marked, marked, plain])
		}),
	)
})

describe("the next game", () => {
	afterEach(() => vi.unstubAllGlobals())

	const nextUrl = `${origin}/api/rooms/${code}/next`

	const finished = (viewer: SeatId) => frameOf({ game: victoryGame(), viewer, version: 9 })

	play("asks for a new room once, and says why it did not open", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const answer = yield* Deferred.make<Response>()
			const button = byId("play-again")

			yield* opens(room.dial(0), finished("A"))
			room.replies.push(Deferred.await(answer))
			yield* tab.click(button)
			yield* tab.expect(button).toHaveText("Opening a new room…")
			yield* tab.expect(button).toHaveAttribute("aria-disabled", "true")

			// Another tab of the host may have been first. This one is on its way already.
			yield* says(room.dial(0), { kind: "next-room" })
			expect(room.requests).toEqual([{ method: "POST", url: nextUrl, body: "" }])

			const refusal = yield* reply(503, '{"kind":"room-unavailable"}')

			yield* happens(() => Deferred.doneUnsafe(answer, Effect.succeed(refusal)))
			yield* tab.expect(byId("next-problem")).toHaveText(/unavailable right now/)
			yield* tab.expect(button).toHaveText("Join the new room")
		}),
	)

	play("lets a player who could not follow the host try again", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), finished("B"))
			yield* tab.expect(byId("play-again")).toBeAbsent()
			room.replies.push(reply(409, '{"kind":"seat-taken"}'))
			yield* says(room.dial(0), { kind: "next-room" })
			yield* tab
				.expect(byId("next-problem"))
				.toHaveText("Could not join the new room. Every seat in this room is taken.")

			const other = "zyxwvutsrqponmlkjihgfedcba"
			const replaceState = vi.fn<History["replaceState"]>()

			vi.stubGlobal("window", { history: { state: {}, replaceState } })

			room.replies.push(reply(200, `{"code":"${other}","seat":"C"}`))
			yield* tab.click(byId("play-again"))
			expect(room.dialed().at(-1)).toContain(`/api/rooms/${other}/socket`)
			expect(Option.isSome(room.dial(0).state.closedWith)).toBe(true)
			expect(replaceState.mock.calls).toEqual([[{}, "", `/r/${other}`]])
		}),
	)

	play("keeps the board in sight when it cannot follow the host a second time", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const refused = reply(409, '{"kind":"started"}')

			yield* opens(room.dial(0), finished("B"))
			room.replies.push(refused, refused)
			yield* says(room.dial(0), { kind: "next-room" })
			yield* tab.expect(byId("next-problem")).toExist()
			yield* tab.click(byId("see-board"))
			yield* tab.expect(byId("next-problem")).toBeAbsent()

			yield* says(room.dial(0), { kind: "next-room" })
			expect(room.requests).toHaveLength(2)
			yield* tab.expect(byId("next-problem")).toBeAbsent()
		}),
	)

	play("reconnects to the finished game when its retry came due during the request", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))
			const answer = yield* Deferred.make<Response>()

			yield* opens(room.dial(0), finished("A"))
			room.replies.push(Deferred.await(answer))
			yield* tab.click(byId("play-again"))
			yield* drops(room.dial(0))
			yield* passes("5 seconds")
			expect(room.dialed()).toHaveLength(1)

			const refusal = yield* reply(503, '{"kind":"room-unavailable"}')

			yield* happens(() => Deferred.doneUnsafe(answer, Effect.succeed(refusal)))
			expect(room.dialed()).toHaveLength(2)
		}),
	)
})
