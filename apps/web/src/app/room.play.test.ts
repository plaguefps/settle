import { roomPaths } from "@settle/protocol"
import { Effect, Option } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import { reply } from "../../test/fake-server"
import { purchaseGame } from "../../test/game-fixture"
import { code, discardGame, frameOf, rollGame } from "../../test/room-fixture"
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
} from "../../test/room-play"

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

/** Lets `millis` pass, and checks that the tab dials once, at the very end of it. */
const dialsAfter = ({ room, millis }: { readonly room: ScriptedRoom; readonly millis: number }) =>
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
			yield* tab.expect(byId("roll")).toBeDisabled(false)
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
			yield* tab.expect(byId("roll")).toBeDisabled()

			yield* dialsAfter({ room, millis: 1000 })
			yield* opens(room.dial(2), toRoll(7))
			yield* tab.expect(status).toHaveText(/Connected\./)
			yield* tab.expect(byId("roll")).toBeDisabled(false)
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

			// The browser cannot tell a lost dial from a missing seat cookie, so the page asks to join.
			yield* refuses(room.dial(0))
			room.replies.push(reply(200, `{"code":"${code}","seat":"A"}`))
			yield* tab.click(byId("join-room"))
			yield* refuses(room.dial(1))
			yield* dialsAfter({ room, millis: 500 })
			expect(room.dialed()).toEqual([marked, marked, marked])

			yield* opens(room.dial(2), toRoll(7))
			yield* passes("5 seconds")
			yield* drops(room.dial(2))
			yield* dialsAfter({ room, millis: 500 })
			expect(room.dialed()).toEqual([marked, marked, marked, plain])
		}),
	)
})

describe("a bot's seat a player takes", () => {
	play(
		"leaves another tab's half-made discard and focus alone, both times it changes hands",
		room =>
			Effect.gen(function* () {
				const tab = yield* openTab(Option.some(code))

				const held = {
					...frameOf({ game: discardGame(), viewer: "B", version: 7 }),
					bots: ["C"] as const,
				}

				const lumber = byId("discard-lumber")

				yield* opens(room.dial(0), held)
				yield* tab.type(lumber, "2")

				yield* says(room.dial(0), { ...held, bots: [], overBots: ["C"] })
				yield* tab.expect(Locator.text("A player took over seat C from its bot.")).toExist()
				yield* tab.expect(lumber).toHaveValue("2")
				yield* says(room.dial(0), held)
				yield* tab.expect(lumber).toHaveValue("2")
				expect(room.focused).toEqual([])
			}),
	)
})
