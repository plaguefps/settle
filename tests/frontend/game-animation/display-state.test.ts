import { describe, expect } from "bun:test"
import {
	commitIncoming,
	createDisplayHand,
	deferIncoming,
	hasPendingResources,
	isDisplayHandOutOfSync,
	reconcileDisplayHand,
	reconcilePending,
	settlePendingWithServer,
	syncDisplayHand,
} from "@/frontend/game-animation/display-state"
import { emptyHand } from "@/shared/game/types"
import { test } from "../../alchemy-test"

describe("display-state", () => {
	test("syncDisplayHand recomputes from server hand while production is pending", () => {
		const serverBefore = { ...emptyHand(), lumber: 1, brick: 2 }
		let state = createDisplayHand(serverBefore)

		state = deferIncoming(state, serverBefore, { lumber: 2 })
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
		state = deferIncoming(state, serverHand, { lumber: 2 })
		state = syncDisplayHand(state, serverHand)

		state = commitIncoming(state, serverHand, "lumber", 1)
		state = syncDisplayHand(state, serverHand)
		expect(state.displayHand.lumber).toBe(2)
		expect(state.pending.lumber).toBe(1)

		state = commitIncoming(state, serverHand, "lumber", 1)
		state = syncDisplayHand(state, serverHand)
		expect(state.displayHand.lumber).toBe(3)
		expect(state.pending.lumber).toBe(0)
	})

	test("reconcilePending clamps stale deferrals after server hand drops", () => {
		const pending = { ...emptyHand(), lumber: 3 }
		const serverHand = { ...emptyHand(), lumber: 1 }
		const reconciled = reconcilePending(pending, serverHand)
		expect(reconciled.lumber).toBe(1)
	})

	test("isDisplayHandOutOfSync detects pending deferrals and per-resource mismatch", () => {
		const serverHand = { ...emptyHand(), grain: 8 }
		let state = createDisplayHand(serverHand)
		state = deferIncoming(state, serverHand, { grain: 5 })
		expect(isDisplayHandOutOfSync(state, serverHand)).toBe(true)

		state = settlePendingWithServer(serverHand)
		expect(isDisplayHandOutOfSync(state, serverHand)).toBe(false)

		const drifted = createDisplayHand({ ...emptyHand(), lumber: 3 })
		const server = { ...emptyHand(), brick: 3 }
		expect(isDisplayHandOutOfSync(drifted, server)).toBe(true)
	})

	test("reconcileDisplayHand syncs without settling while animations run", () => {
		const serverHand = { ...emptyHand(), lumber: 3 }
		let state = createDisplayHand(serverHand)
		state = deferIncoming(state, serverHand, { lumber: 2 })

		const synced = reconcileDisplayHand(state, serverHand, { settleWhenIdle: false })
		expect(synced.pending.lumber).toBe(2)
		expect(synced.displayHand.lumber).toBe(1)
	})

	test("reconcileDisplayHand settles when idle and out of sync", () => {
		const serverHand = { ...emptyHand(), grain: 8 }
		let state = createDisplayHand(serverHand)
		state = deferIncoming(state, serverHand, { grain: 5 })

		const settled = reconcileDisplayHand(state, serverHand, { settleWhenIdle: true })
		expect(settled.displayHand).toEqual(serverHand)
		expect(hasPendingResources(settled.pending)).toBe(false)
	})

	test("reconcileDisplayHand forceSettle clears pending immediately", () => {
		const serverHand = { ...emptyHand(), wool: 4 }
		let state = createDisplayHand(serverHand)
		state = deferIncoming(state, serverHand, { wool: 2 })

		const settled = reconcileDisplayHand(state, serverHand, { forceSettle: true })
		expect(settled.displayHand).toEqual(serverHand)
		expect(hasPendingResources(settled.pending)).toBe(false)
	})

	test("settlePendingWithServer clears pending and matches server", () => {
		const serverHand = { ...emptyHand(), wool: 4, grain: 2 }
		let state = createDisplayHand(serverHand)
		state = deferIncoming(state, serverHand, { wool: 2 })
		expect(hasPendingResources(state.pending)).toBe(true)

		state = settlePendingWithServer(serverHand)
		expect(state.displayHand).toEqual(serverHand)
		expect(hasPendingResources(state.pending)).toBe(false)
	})
})
