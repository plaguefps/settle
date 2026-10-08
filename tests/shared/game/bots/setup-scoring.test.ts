import { describe, expect } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { scoreSetupIntersection } from "@/shared/game/bots/setup-scoring"
import { canBuildSettlement } from "@/shared/game/building/validators"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { INTERSECTION_COUNT } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

describe("scoreSetupIntersection", () => {
	it("prefers an empty high-production port spot over an opponent-adjacent hotspot", () => {
		const board = runResult(generateBoard(99))
		expect(board.ok).toBe(true)
		if (!board.ok) return

		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", defaultRoomSettings())
		state = {
			...state,
			phase: "setup",
			setupRound: 1,
			board: board.value,
			buildings: [{ intersectionId: 10, playerId: uid("other"), kind: "settlement" }],
		}

		const botId = uid("bot:1")
		let bestAway = -Infinity
		let bestContested = -Infinity

		for (let i = 0; i < INTERSECTION_COUNT; i++) {
			if (!canBuildSettlement(state, i, botId, true)) continue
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
