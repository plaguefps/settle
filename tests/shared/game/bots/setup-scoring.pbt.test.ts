import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { generateBoard } from "@/shared/game/board/generate"
import { scoreSetupIntersection } from "@/shared/game/bots/setup-scoring"
import { isPlayableIntersection } from "@/shared/game/building/validators"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, initPlayerStates } from "@/shared/game/core/state-types"
import { INTERSECTION_COUNT } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

const PLAYABLE_IDS = Array.from({ length: INTERSECTION_COUNT }, (_, i) => i).filter(
	isPlayableIntersection,
)

function setupState(seed: number): GameState {
	const board = runResult(generateBoard(seed))
	if (!board.ok) throw board.error
	const base = createInitialGameStateForTest("r", "R", "p1", "P1", defaultRoomSettings())
	const players = [
		{ userId: uid("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
	]
	return {
		...base,
		phase: "setup",
		setupRound: 1,
		players,
		playerStates: initPlayerStates({ ...base, players }),
		board: board.value,
		buildings: [],
		roads: [],
		currentPlayerIndex: 0,
		hasRolled: false,
		lastDice: null,
		pendingDiscard: [],
		pendingRobberMove: false,
	}
}

describe("scoreSetupIntersection", () => {
	it("should always return a finite score for playable intersections", () => {
		fc.assert(
			fc.property(
				fc.integer(),
				fc.constantFrom(...PLAYABLE_IDS),
				fc.nat({ max: 20 }),
				(seed, intersectionId, round2Bonus) => {
					// Arrange
					const state = setupState(seed)

					// Act
					const score = scoreSetupIntersection(state, intersectionId, uid("p1"), round2Bonus)

					// Assert
					expect(Number.isFinite(score)).toBe(true)
				},
			),
		)
	})

	it("should increase when the round-2 resource bonus increases", () => {
		fc.assert(
			fc.property(
				fc.integer(),
				fc.constantFrom(...PLAYABLE_IDS),
				fc.nat({ max: 10 }),
				(seed, intersectionId, bonus) => {
					// Arrange
					const state = setupState(seed)

					// Act
					const low = scoreSetupIntersection(state, intersectionId, uid("p1"), bonus)
					const high = scoreSetupIntersection(state, intersectionId, uid("p1"), bonus + 1)

					// Assert
					expect(high).toBe(low + 1)
				},
			),
		)
	})
})
