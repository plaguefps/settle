import { describe, expect, test } from "bun:test"
import {
	commitIncoming,
	createDisplayHand,
	deferIncoming,
	syncDisplayHand,
} from "@/frontend/game-animation/display-state"
import { emptyHand } from "@/shared/game/types"

describe("display-state", () => {
	test("syncDisplayHand recomputes from server hand while production is pending", () => {
		const serverBefore = { ...emptyHand(), lumber: 1, brick: 2 }
		let state = createDisplayHand(serverBefore)

		state = deferIncoming(state, { lumber: 2 })
		expect(state.displayHand.lumber).toBe(0)
		expect(state.pending.lumber).toBe(2)

		const serverAfter = { ...emptyHand(), lumber: 3, brick: 2 }
		state = syncDisplayHand(state, serverAfter)

		expect(state.displayHand.lumber).toBe(1)
		expect(state.displayHand.brick).toBe(2)
		expect(state.pending.lumber).toBe(2)
	})

	test("commitIncoming clears pending and matches server hand", () => {
		const serverHand = { ...emptyHand(), lumber: 3, brick: 2 }
		let state = createDisplayHand(serverHand)
		state = deferIncoming(state, { lumber: 2 })
		state = syncDisplayHand(state, serverHand)

		state = commitIncoming(state, "lumber", 1)
		state = syncDisplayHand(state, serverHand)
		expect(state.displayHand.lumber).toBe(2)
		expect(state.pending.lumber).toBe(1)

		state = commitIncoming(state, "lumber", 1)
		state = syncDisplayHand(state, serverHand)
		expect(state.displayHand.lumber).toBe(3)
		expect(state.pending.lumber).toBe(0)
	})
})
