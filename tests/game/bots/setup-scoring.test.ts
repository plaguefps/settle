import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { generateBoard } from "@/game/board/generate"
import { scoreSetupIntersection } from "@/game/bots/setup-scoring"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { canBuildSettlement } from "@/game/rules/validators"
import { createInitialGameStateForTest } from "@/game/state/types"
import { INTERSECTION_COUNT } from "@/game/topology/hexes"

describe("scoreSetupIntersection", () => {
	it("prefers an empty high-production port spot over an opponent-adjacent hotspot", () => {
		const board = generateBoard(99)
		expect(Result.isOk(board)).toBe(true)
		if (Result.isError(board)) return

		let state = createInitialGameStateForTest(
			"r1",
			"Room",
			"host",
			"Host",
			roomSettingsSchema.parse({}),
		)
		state = {
			...state,
			phase: "setup",
			setupRound: 1,
			board: board.value,
			buildings: [{ intersectionId: 10, playerId: "other", kind: "settlement" }],
		}

		const botId = "bot:1"
		let bestAway = -Infinity
		let bestContested = -Infinity

		for (let i = 0; i < INTERSECTION_COUNT; i++) {
			if (Result.isError(canBuildSettlement(state, i, botId, true))) continue
			const neighbors = [9, 10, 11, 14, 15]
			const score = scoreSetupIntersection(state, i, botId, 0)
			if (neighbors.includes(i)) {
				bestContested = Math.max(bestContested, score)
			} else {
				bestAway = Math.max(bestAway, score)
			}
		}

		expect(bestAway).toBeGreaterThan(bestContested)
	})
})
