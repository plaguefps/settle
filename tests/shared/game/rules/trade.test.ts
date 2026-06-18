import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, initPlayerStates } from "@/shared/game/core/state-types"
import {
	bankTradeReceiveCredits,
	getPlayerPortAccess,
	getResourceBankRate,
	initialBankStock,
	tradeSidesOverlap,
	validateBankTrade,
} from "@/shared/game/trading/trade"
import { addResources, emptyHand } from "@/shared/game/types"
import { runResult } from "../../../helpers/effect"
import { asPlayerId, asUserId } from "../../../helpers/test-ids"

function playingState(seed = 42): GameState {
	const board = runResult(generateBoard(seed))
	if (!board.ok) throw board.error
	const base = createInitialGameStateForTest("r", "R", "p1", "P1", defaultRoomSettings())
	const players = [
		{ userId: asUserId("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: asUserId("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
	]
	return {
		...base,
		phase: "playing",
		players,
		playerStates: initPlayerStates({ ...base, players }),
		board: board.value,
		buildings: [],
		roads: [],
		currentPlayerIndex: 0,
		hasRolled: true,
		bankStock: initialBankStock(),
		activeTradeOffers: [],
	}
}

describe("bankTradeReceiveCredits", () => {
	it("uses 4:1 for resources without a port", () => {
		const access = { special2: new Set<"lumber">(), generic3: false }
		expect(bankTradeReceiveCredits({ brick: 4 }, access)).toEqual({ ok: true, credits: 1 })
	})

	it("mixes 2:1 on one resource with 4:1 on another", () => {
		const access = { special2: new Set(["lumber"] as const), generic3: false }
		const result = bankTradeReceiveCredits({ lumber: 2, brick: 4 }, access)
		expect(result).toEqual({ ok: true, credits: 2 })
	})

	it("rejects invalid bundle for port rate", () => {
		const access = { special2: new Set(["lumber"] as const), generic3: false }
		expect(bankTradeReceiveCredits({ lumber: 3 }, access).ok).toBe(false)
	})
})

describe("validateBankTrade", () => {
	it("accepts mixed-rate trade when credits match receive", () => {
		let state = playingState()
		const lumberPort = state.board!.ports.find(
			p => p.type === "special_2" && p.resource === "lumber",
		)!
		state = {
			...state,
			buildings: [
				{
					intersectionId: lumberPort.intersectionIds[0],
					playerId: asPlayerId("p1"),
					kind: "settlement",
				},
			],
			playerStates: state.playerStates.map(p =>
				p.userId === "p1" ? { ...p, hand: addResources(emptyHand(), { lumber: 2, brick: 4 }) } : p,
			),
		}
		const result = validateBankTrade(state, asUserId("p1"), { lumber: 2, brick: 4 }, { grain: 2 })
		expect(result.ok).toBe(true)
	})

	it("rejects when bank lacks stock", () => {
		const state = playingState()
		const depleted = { ...state, bankStock: { ...initialBankStock(), ore: 1 } }
		const withHand = {
			...depleted,
			playerStates: depleted.playerStates.map(p =>
				p.userId === "p1" ? { ...p, hand: addResources(emptyHand(), { brick: 4 }) } : p,
			),
		}
		const result = validateBankTrade(withHand, asUserId("p1"), { brick: 4 }, { ore: 2 })
		expect(result.ok).toBe(false)
	})

	it("rejects trading a resource for itself", () => {
		const state = playingState()
		const withHand = {
			...state,
			playerStates: state.playerStates.map(p =>
				p.userId === "p1" ? { ...p, hand: addResources(emptyHand(), { lumber: 4 }) } : p,
			),
		}
		const result = validateBankTrade(withHand, asUserId("p1"), { lumber: 4 }, { lumber: 1 })
		expect(result.ok).toBe(false)
		if (!result.ok) expect(result.reason).toContain("itself")
	})
})

describe("tradeSidesOverlap", () => {
	it("detects overlapping resources", () => {
		expect(tradeSidesOverlap({ lumber: 4 }, { lumber: 1 })).toBe(true)
		expect(tradeSidesOverlap({ lumber: 4, brick: 2 }, { ore: 1 })).toBe(false)
	})
})

describe("getResourceBankRate", () => {
	it("returns 2 for special port resource", () => {
		let state = playingState()
		const port = state.board!.ports.find(p => p.type === "special_2" && p.resource === "wool")!
		state = {
			...state,
			buildings: [
				{ intersectionId: port.intersectionIds[0], playerId: asPlayerId("p1"), kind: "settlement" },
			],
		}
		const access = getPlayerPortAccess(state, asUserId("p1"))
		expect(getResourceBankRate(access, "wool")).toBe(2)
		expect(getResourceBankRate(access, "brick")).toBe(4)
	})
})
