import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { generateBoard } from "@/shared/game/board/generate"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	computeTotalVP,
	createInitialGameStateForTest,
	initPlayerStates,
	resourceCount,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"
import { INTERSECTION_COUNT } from "@/shared/game/topology/hexes"
import { addResources, emptyHand } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { resourceHandArb } from "../../../helpers/arbitraries"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

function playingState(overrides: Partial<GameState> = {}): GameState {
	const board = runResult(generateBoard(11))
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
		lastDice: [1, 2],
		pendingDiscard: [],
		pendingRobberMove: false,
		...overrides,
	}
}

describe("toPublicState", () => {
	it("should expose resourceCount equal to the private hand sum", () => {
		fc.assert(
			fc.property(resourceHandArb, resourceHandArb, (hand1, hand2) => {
				// Arrange
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, hand: hand1 } : { ...p, hand: hand2 },
				)

				// Act
				const pub = toPublicState(state)

				// Assert
				for (const ps of pub.playerStates) {
					const privatePlayer = state.playerStates.find(p => p.userId === ps.userId)!
					expect(ps.resourceCount).toBe(resourceCount(privatePlayer.hand))
					expect("hand" in ps).toBe(false)
					expect("devCards" in ps).toBe(false)
				}
			}),
		)
	})

	it("should never expose the development deck", () => {
		fc.assert(
			fc.property(fc.integer(), _seed => {
				// Arrange
				const state = playingState()

				// Act
				const pub = toPublicState(state)

				// Assert
				expect("devDeck" in pub).toBe(false)
				expect(pub.devCardsRemaining).toBe(state.devDeck.length)
			}),
		)
	})
})

describe("toPlayerPrivateState", () => {
	it("should reveal the viewer's hand and hide opponents' hands", () => {
		fc.assert(
			fc.property(resourceHandArb, resourceHandArb, (hand1, hand2) => {
				// Arrange
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, hand: hand1 } : { ...p, hand: hand2 },
				)

				// Act
				const priv = toPlayerPrivateState(state, uid("p1"))
				const pub = toPublicState(state)

				// Assert
				expect(priv?.hand).toEqual(hand1)
				expect(pub.playerStates.find(p => p.userId === uid("p2"))).not.toHaveProperty("hand")
			}),
		)
	})

	it("should report totalVictoryPoints at least the public victory points", () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(fc.integer({ min: 0, max: INTERSECTION_COUNT - 1 }), {
					minLength: 0,
					maxLength: 4,
				}),
				fc.nat({ max: 5 }),
				(intersectionIds, vpCards) => {
					// Arrange
					const state = playingState({
						buildings: intersectionIds.map(intersectionId => ({
							intersectionId,
							playerId: uid("p1"),
							kind: "settlement" as const,
						})),
					})
					state.playerStates = state.playerStates.map(p =>
						p.userId === uid("p1") ? { ...p, victoryPointCards: vpCards } : p,
					)

					// Act
					const pub = toPublicState(state)
					const priv = toPlayerPrivateState(state, uid("p1"))
					const publicVp = pub.playerStates.find(p => p.userId === uid("p1"))?.victoryPoints ?? 0

					// Assert
					expect(priv?.totalVictoryPoints).toBe(computeTotalVP(state, uid("p1")))
					expect(priv!.totalVictoryPoints).toBeGreaterThanOrEqual(publicVp)
					expect(priv!.totalVictoryPoints).toBe(publicVp + vpCards)
				},
			),
		)
	})
})

describe("resourceCount", () => {
	it("should match summing an empty-based hand", () => {
		fc.assert(
			fc.property(resourceHandArb, hand => {
				// Arrange / Act / Assert
				expect(resourceCount(hand)).toBe(resourceCount(addResources(emptyHand(), hand)))
			}),
		)
	})
})
