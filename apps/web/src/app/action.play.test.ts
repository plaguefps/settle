import { Locator } from "@effect/ui/testing"
import { Effect, Option } from "effect"
import { describe, expect } from "vite-plus/test"
import { purchaseGame } from "../../test/game-fixture"
import { code, frameOf, offerGame, rollGame } from "../../test/online-fixture"
import { byId, opens, openTab, play, says } from "../../test/room-play"

const toRoll = (version: number) => frameOf({ game: rollGame, viewer: "A", version })

const status = byId("turn-status")

const gameLog = Locator.attr("aria-label", "Game log")

describe("an action", () => {
	play("sends the displayed roll, shows the answer, and moves focus to what comes next", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), toRoll(7))
			yield* tab.click(byId("roll"))

			expect(room.dial(0).state.sent).toEqual([
				'{"kind":"submit","id":1,"attempt":{"kind":"roll","expected":{"generation":0,"revision":1,"seat":"A"}}}',
			])
			yield* tab.expect(byId("roll")).toBeDisabled()
			yield* tab.expect(status).toHaveText(/Sending your action\. Wait for the room\./)
			expect(room.focused).toEqual([])

			yield* says(room.dial(0), frameOf({ game: purchaseGame(), viewer: "A", version: 8 }))
			expect(room.focused).toEqual([])

			yield* says(room.dial(0), { kind: "accepted", id: 1 })
			yield* tab.expect(byId("roll")).toBeAbsent()
			yield* tab.expect(byId("maritime-pair")).toBeDisabled(false)
			yield* tab.expect(gameLog).toHaveText(/Seat A rolled 1 \+ 1 = 2\./)
			expect(room.focused).toEqual(["maritime-pair"])
		}),
	)

	play("that the room refuses says why, and can be tried again", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), toRoll(7))
			yield* tab.click(byId("roll"))
			yield* says(room.dial(0), {
				kind: "rejected",
				id: Option.some(1),
				reason: { kind: "absent" },
			})
			yield* tab
				.expect(status)
				.toHaveText(/A bot is playing your seat\. Join again to take it back\./)
			yield* tab.expect(byId("roll")).toBeDisabled(false)
			expect(room.focused).toEqual([])

			yield* tab.click(byId("roll"))
			expect(room.dial(0).state.sent).toHaveLength(2)
		}),
	)
})

describe("a pushed view", () => {
	play("moves focus to the decision it hands this seat", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), frameOf({ game: rollGame, viewer: "B", version: 7 }))
			expect(room.focused).toEqual([])

			yield* says(room.dial(0), frameOf({ game: offerGame(), viewer: "B", version: 8 }))
			yield* tab.expect(byId("trade-close-recipient")).toBeDisabled(false)
			expect(room.focused).toEqual(["trade-close-recipient"])
		}),
	)

	play("leaves focus alone when the decision is another seat's", room =>
		Effect.gen(function* () {
			const tab = yield* openTab(Option.some(code))

			yield* opens(room.dial(0), frameOf({ game: rollGame, viewer: "C", version: 7 }))
			yield* says(room.dial(0), frameOf({ game: offerGame(), viewer: "C", version: 8 }))
			yield* tab.expect(byId("trade-close-recipient")).toBeAbsent()
			expect(room.focused).toEqual([])
		}),
	)
})
