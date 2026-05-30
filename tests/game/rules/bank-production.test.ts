import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { generateBoard } from "@/game/board/generate"
import { roomSettingsSchema } from "@/game/protocol/messages"
import {
	applyDiceProduction,
	distributeHexProduction,
	sortProducersByPriority,
} from "@/game/rules/bank-production"
import { createInitialGameStateForTest } from "@/game/state/types"
import { initPlayerStates } from "@/game/state/types"

describe("distributeHexProduction", () => {
	const priority = ["p1", "p2", "p3"]

	it("grants full demand when bank has enough", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			5,
			[
				{ playerId: "p1", amount: 2 },
				{ playerId: "p2", amount: 1 },
			],
			priority,
		)
		expect(shortfall).toBe(false)
		expect(distributed).toBe(3)
		expect(grants.get("p1")).toBe(2)
		expect(grants.get("p2")).toBe(1)
	})

	it("prioritizes active player in round-robin when stock is partial", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			3,
			[
				{ playerId: "p2", amount: 2 },
				{ playerId: "p1", amount: 2 },
			],
			priority,
		)
		expect(shortfall).toBe(true)
		expect(distributed).toBe(3)
		expect(grants.get("p1")).toBe(2)
		expect(grants.get("p2")).toBe(1)
	})

	it("reports shortfall when stock is zero", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			0,
			[{ playerId: "p1", amount: 1 }],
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
				{ playerId: "p3", amount: 1 },
				{ playerId: "p1", amount: 1 },
			],
			["p1", "p2", "p3"],
		)
		expect(sorted.map(p => p.playerId)).toEqual(["p1", "p3"])
	})
})

describe("applyDiceProduction", () => {
	it("reports hexes blocked by the robber", () => {
		const board = generateBoard(42)
		if (!Result.isOk(board)) throw board.error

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

		const base = createInitialGameStateForTest(
			"room1",
			"Test",
			"p1",
			"P1",
			roomSettingsSchema.parse({}),
		)
		const state = {
			...base,
			phase: "playing" as const,
			board: { ...board.value, robberHexId: targetHexId },
			playerStates: initPlayerStates({
				...base,
				players: [
					{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
					{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
				],
			}),
			currentPlayerIndex: 0,
		}

		const { grants, robberBlockedHexIds } = applyDiceProduction(state, targetTotal!)
		expect(robberBlockedHexIds).toEqual([targetHexId])
		expect(grants.size).toBe(0)
	})
})
