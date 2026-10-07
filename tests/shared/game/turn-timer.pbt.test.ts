import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { generateBoard } from "@/shared/game/board/generate"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	createInitialGameStateForTest,
	getCurrentPlayer,
	initPlayerStates,
} from "@/shared/game/core/state-types"
import { HEX_COUNT } from "@/shared/game/topology/hexes"
import {
	diceRollWeight,
	pickAutoDiscardCards,
	scoreRobberHexImpact,
} from "@/shared/game/turn-timer"
import { RESOURCES, emptyHand, type ResourceHand } from "@/shared/game/types"
import { it } from "../../alchemy-test"
import { boundedResourceHandArb } from "../../helpers/arbitraries"
import { runResult } from "../../helpers/effect"
import { uid } from "../../helpers/test-ids"

const TWO_D6_WEIGHT: Record<number, number> = {
	2: 1,
	3: 2,
	4: 3,
	5: 4,
	6: 5,
	7: 6,
	8: 5,
	9: 4,
	10: 3,
	11: 2,
	12: 1,
}

function playingState(overrides: Partial<GameState> = {}): GameState {
	const board = runResult(generateBoard(13))
	if (!board.ok) throw board.error
	const base = createInitialGameStateForTest("r", "R", "p1", "P1", defaultRoomSettings())
	const players = [
		{ userId: uid("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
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
		lastDice: [3, 4],
		pendingDiscard: [uid("p1")],
		pendingRobberMove: false,
		...overrides,
	}
}

describe("diceRollWeight", () => {
	it("should match two-dice combinatorics for totals 2 through 12", () => {
		fc.assert(
			fc.property(fc.integer({ min: 2, max: 12 }), total => {
				// Arrange / Act / Assert
				expect(diceRollWeight(total)).toBe(TWO_D6_WEIGHT[total]!)
			}),
		)
	})

	it("should return 0 for null and out-of-range totals", () => {
		fc.assert(
			fc.property(
				fc.oneof(fc.constant(null), fc.integer({ max: 1 }), fc.integer({ min: 13 })),
				value => {
					// Arrange / Act / Assert
					expect(diceRollWeight(value)).toBe(0)
				},
			),
		)
	})
})

describe("pickAutoDiscardCards", () => {
	it("should discard floor(handTotal/2) cards that are a subset of the hand", () => {
		fc.assert(
			fc.property(boundedResourceHandArb, hand => {
				// Arrange
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, hand } : p,
				)
				const total = RESOURCES.reduce((sum, r) => sum + hand[r], 0)
				const required = Math.floor(total / 2)

				// Act
				const cards = pickAutoDiscardCards(state, uid("p1"))

				// Assert
				expect(cards).not.toBeNull()
				const discarded = cards as ResourceHand
				expect(RESOURCES.reduce((sum, r) => sum + discarded[r], 0)).toBe(required)
				for (const r of RESOURCES) {
					expect(discarded[r]).toBeLessThanOrEqual(hand[r])
					expect(discarded[r]).toBeGreaterThanOrEqual(0)
				}
			}),
		)
	})

	it("should return null when the player is not pending discard", () => {
		fc.assert(
			fc.property(boundedResourceHandArb, hand => {
				// Arrange
				const state = playingState({ pendingDiscard: [] })
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, hand } : p,
				)

				// Act / Assert
				expect(pickAutoDiscardCards(state, uid("p1"))).toBeNull()
			}),
		)
	})

	it("should return an empty hand when fewer than 2 cards are held", () => {
		fc.assert(
			fc.property(fc.constantFrom(0, 1), total => {
				// Arrange
				const hand = emptyHand()
				if (total === 1) hand.lumber = 1
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, hand } : p,
				)

				// Act
				const cards = pickAutoDiscardCards(state, uid("p1"))

				// Assert
				expect(cards).toEqual(emptyHand())
			}),
		)
	})
})

describe("scoreRobberHexImpact", () => {
	it("should return null for the hex already occupied by the robber", () => {
		fc.assert(
			fc.property(fc.integer(), _seed => {
				// Arrange
				const state = playingState()
				const robberHexId = state.board!.robberHexId
				const thiefId = getCurrentPlayer(state)!.userId

				// Act / Assert
				expect(scoreRobberHexImpact(state, robberHexId, thiefId)).toBeNull()
			}),
		)
	})

	it("should return null when only the thief occupies the hex", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: HEX_COUNT - 1 }), hexId => {
				// Arrange
				const state = playingState()
				const thiefId = uid("p1")
				// no buildings → no opponents on any hex

				// Act
				const score = scoreRobberHexImpact(state, hexId, thiefId)

				// Assert
				if (hexId === state.board!.robberHexId) expect(score).toBeNull()
				else expect(score).toBeNull()
			}),
		)
	})
})
