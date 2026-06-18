import { describe, expect, it } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { initPlayerStates } from "@/shared/game/core/state-types"
import {
	applyDiceProduction,
	distributeHexProduction,
	sortProducersByPriority,
} from "@/shared/game/rules/bank-production"
import { runResult } from "../../../helpers/effect"
import { asPlayerId, asUserId } from "../../../helpers/test-ids"

describe("distributeHexProduction", () => {
	const priority = [asUserId("p1"), asUserId("p2"), asUserId("p3")]

	it("grants full demand when bank has enough", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			5,
			[
				{ playerId: asPlayerId("p1"), amount: 2 },
				{ playerId: asPlayerId("p2"), amount: 1 },
			],
			priority,
		)
		expect(shortfall).toBe(false)
		expect(distributed).toBe(3)
		expect(grants.get(asUserId("p1"))).toBe(2)
		expect(grants.get(asUserId("p2"))).toBe(1)
	})

	it("prioritizes active player in round-robin when stock is partial", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			3,
			[
				{ playerId: asPlayerId("p2"), amount: 2 },
				{ playerId: asPlayerId("p1"), amount: 2 },
			],
			priority,
		)
		expect(shortfall).toBe(true)
		expect(distributed).toBe(3)
		expect(grants.get(asUserId("p1"))).toBe(2)
		expect(grants.get(asUserId("p2"))).toBe(1)
	})

	it("reports shortfall when stock is zero", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			0,
			[{ playerId: asPlayerId("p1"), amount: 1 }],
			priority,
		)
		expect(shortfall).toBe(true)
		expect(distributed).toBe(0)
		expect(grants.size).toBe(0)
	})
})

describe("sortProducersByPriority", () => {
	it("orders producers by priority list", () => {
		const sorted = sortProducersByPriority(
			[
				{ playerId: asPlayerId("p3"), amount: 1 },
				{ playerId: asPlayerId("p1"), amount: 1 },
			],
			[asUserId("p1"), asUserId("p2"), asUserId("p3")],
		)
		expect(sorted.map(p => p.playerId)).toEqual([asPlayerId("p1"), asPlayerId("p3")])
	})
})

describe("applyDiceProduction", () => {
	it("reports hexes blocked by the robber", () => {
		const board = runResult(generateBoard(42))
		if (!board.ok) throw board.error

		let targetHexId = -1
		let targetTotal: number | null = null
		for (let h = 0; h < board.value.hexes.length; h++) {
			const hex = board.value.hexes[h]!
			if (hex.terrain === "desert" || hex.number === null) continue
			targetHexId = h
			targetTotal = hex.number
			break
		}
		expect(targetHexId).toBeGreaterThanOrEqual(0)

		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const state = {
			...base,
			phase: "playing" as const,
			board: { ...board.value, robberHexId: targetHexId },
			playerStates: initPlayerStates({
				...base,
				players: [
					{
						userId: asUserId("p1"),
						displayName: "P1",
						isHost: true,
						ready: true,
						color: "#e74c3c",
					},
					{
						userId: asUserId("p2"),
						displayName: "P2",
						isHost: false,
						ready: true,
						color: "#3498db",
					},
				],
			}),
			currentPlayerIndex: 0,
		}

		const { grants, robberBlockedHexIds, hexProductions } = applyDiceProduction(state, targetTotal!)
		expect(robberBlockedHexIds).toEqual([targetHexId])
		expect(grants.size).toBe(0)
		expect(hexProductions).toEqual([])
	})
})
