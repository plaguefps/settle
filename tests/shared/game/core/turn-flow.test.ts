import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { generateBoard } from "@/shared/game/board/generate"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	computeRoadLength,
	createInitialGameStateForTest,
	initPlayerStates,
} from "@/shared/game/core/state-types"
import {
	advanceTurnAfterPlayerEnd,
	tryAutoEndTurnForVictory,
	updateBonuses,
} from "@/shared/game/core/turn-flow"
import { EDGE_COUNT } from "@/shared/game/topology/hexes"
import { LARGEST_ARMY_MIN, LONGEST_ROAD_MIN } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

function playingState(overrides: Partial<GameState> = {}): GameState {
	const board = runResult(generateBoard(7))
	if (!board.ok) throw board.error
	const base = createInitialGameStateForTest("r", "R", "p1", "P1", defaultRoomSettings())
	const players = [
		{ userId: uid("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
	]
	const state: GameState = {
		...base,
		phase: "playing",
		players,
		playerStates: initPlayerStates({ ...base, players }),
		board: board.value,
		buildings: [],
		roads: [],
		currentPlayerIndex: 0,
		hasRolled: true,
		lastDice: [2, 3],
		pendingDiscard: [],
		pendingRobberMove: false,
		...overrides,
	}
	return state
}

describe("updateBonuses", () => {
	it("should award longest road only at or above the minimum length", () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(fc.integer({ min: 0, max: EDGE_COUNT - 1 }), {
					minLength: 0,
					maxLength: 12,
				}),
				edgeIds => {
					// Arrange
					const state = playingState({
						roads: edgeIds.map(edgeId => ({ edgeId, playerId: uid("p1") })),
					})

					// Act
					const next = updateBonuses(state)
					const length = computeRoadLength(next, uid("p1"))

					// Assert
					if (length >= LONGEST_ROAD_MIN) {
						expect(next.longestRoadPlayerId).toBe(uid("p1"))
					}
				},
			),
		)
	})

	it("should award largest army only at or above the minimum knights", () => {
		fc.assert(
			fc.property(fc.nat({ max: 10 }), fc.nat({ max: 10 }), (k1, k2) => {
				// Arrange
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, knightsPlayed: k1 } : { ...p, knightsPlayed: k2 },
				)

				// Act
				const next = updateBonuses(state)

				// Assert
				const max = Math.max(k1, k2)
				if (max < LARGEST_ARMY_MIN) {
					expect(next.largestArmyPlayerId).toBe(state.largestArmyPlayerId)
				} else if (k1 > k2 && k1 >= LARGEST_ARMY_MIN) {
					expect(next.largestArmyPlayerId).toBe(uid("p1"))
				} else if (k2 > k1 && k2 >= LARGEST_ARMY_MIN) {
					expect(next.largestArmyPlayerId).toBe(uid("p2"))
				}
			}),
		)
	})
})

describe("advanceTurnAfterPlayerEnd", () => {
	it("should advance the current player index modulo seat count", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 1 }), startIndex => {
				// Arrange
				const state = playingState({ currentPlayerIndex: startIndex, hasRolled: true })
				const playerId = state.playerStates[startIndex]!.userId

				// Act
				const next = advanceTurnAfterPlayerEnd(state, playerId)

				// Assert
				if (next.phase === "playing") {
					expect(next.currentPlayerIndex).toBe((startIndex + 1) % state.playerStates.length)
					expect(next.hasRolled).toBe(false)
					expect(next.hasBuiltThisTurn).toBe(false)
					expect(next.devCardPlayedThisTurn).toBe(false)
					expect(next.pendingRobberMove).toBe(false)
					expect(next.roadBuildingPending).toBeNull()
				}
			}),
		)
	})
})

describe("tryAutoEndTurnForVictory", () => {
	it("should leave non-playing phases unchanged", () => {
		fc.assert(
			fc.property(fc.constantFrom("lobby", "setup", "finished"), phase => {
				// Arrange
				const state = playingState({ phase })

				// Act
				const next = tryAutoEndTurnForVictory(state)

				// Assert
				expect(next).toBe(state)
			}),
		)
	})
})
