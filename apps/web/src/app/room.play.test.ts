import { roomPaths } from "@settle/protocol"
import { Effect, Option } from "effect"
import { describe, expect } from "vite-plus/test"
import { code, frameOf, rollGame } from "../../test/online-fixture"
import { byId, happens, opens, openTab, passes, play, refuses } from "../../test/room-play"

const marked = `ws://localhost:5199${roomPaths.join(code)}`

const frame = (version: number) => frameOf({ game: rollGame, viewer: "A", version })

describe("join marker", () => {
	play("survives a Join again whose first dial fails", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), frame(7))
			yield* happens(() => room.dial(0).closeFromRoom(4002, "inactive"))
			yield* tab.click(byId("rejoin-room"))
			yield* refuses(room.dial(1))
			yield* passes("500 millis")

			expect(room.dialed()).toEqual([marked, marked, marked])
		}),
	)
})
