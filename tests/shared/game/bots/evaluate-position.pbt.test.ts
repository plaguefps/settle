import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { generateBoard } from "@/shared/game/board/generate"
import { buildBotView } from "@/shared/game/bots/bot-view"
import { evaluatePosition, selfVictoryPoints } from "@/shared/game/bots/evaluate-position"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, initPlayerStates } from "@/shared/game/core/state-types"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

function playingState(overrides: Partial<GameState> = {}): GameState {
	const board = runResult(generateBoard(19))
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
		lastDice: [1, 1],
		pendingDiscard: [],
		pendingRobberMove: false,
		...overrides,
	}
}

describe("evaluatePosition", () => {
	it("should always return a finite number for a valid bot view", () => {
		fc.assert(
			fc.property(fc.nat({ max: 5 }), vpCards => {
				// Arrange
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, victoryPointCards: vpCards } : p,
				)
				const view = buildBotView(state, uid("p1"))
				expect(view).not.toBeNull()

				// Act
				const score = evaluatePosition(view!, state)

				// Assert
				expect(Number.isFinite(score)).toBe(true)
			}),
		)
	})

	it("should never decrease when the bot gains a victory point card", () => {
		fc.assert(
			fc.property(fc.nat({ max: 4 }), vpCards => {
				// Arrange
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, victoryPointCards: vpCards } : p,
				)
				const view = buildBotView(state, uid("p1"))!
				const before = evaluatePosition(view, state)

				const richer = {
					...state,
					playerStates: state.playerStates.map(p =>
						p.userId === uid("p1") ? { ...p, victoryPointCards: vpCards + 1 } : p,
					),
				}
				const richerView = buildBotView(richer, uid("p1"))!

				// Act
				const after = evaluatePosition(richerView, richer)

				// Assert
				expect(after).toBeGreaterThanOrEqual(before)
				expect(selfVictoryPoints(richerView)).toBe(selfVictoryPoints(view) + 1)
			}),
		)
	})
})

describe("selfVictoryPoints", () => {
	it("should equal the private totalVictoryPoints field", () => {
		fc.assert(
			fc.property(fc.nat({ max: 8 }), vpCards => {
				// Arrange
				const state = playingState()
				state.playerStates = state.playerStates.map(p =>
					p.userId === uid("p1") ? { ...p, victoryPointCards: vpCards } : p,
				)
				const view = buildBotView(state, uid("p1"))!

				// Act / Assert
				expect(selfVictoryPoints(view)).toBe(view.private.totalVictoryPoints)
			}),
		)
	})
})
