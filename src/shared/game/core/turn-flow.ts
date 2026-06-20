import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { enterFinishedState } from "@/shared/game/core/match-lifecycle"
import { computeRoadLength, computeTotalVP, getCurrentPlayer } from "@/shared/game/core/state-types"
import { removeOffersForPlayer } from "@/shared/game/trading/trade"
import { clearTurnTimers, withRollTimer } from "@/shared/game/turn-timer"
import { DEFAULT_VP_TO_WIN, LARGEST_ARMY_MIN, LONGEST_ROAD_MIN } from "@/shared/game/types"
import { appendTurnSeparator } from "./game-log"
import { canCompleteTurn } from "./playing-turn"

function playerMeetsVictoryThreshold(state: GameState, userId: UserId): boolean {
	const vpTarget = state.settings.victoryPoints ?? DEFAULT_VP_TO_WIN
	return computeTotalVP(state, userId) >= vpTarget
}

/** Update bonuses. */
export function updateBonuses(state: GameState): GameState {
	let longestRoadPlayerId = state.longestRoadPlayerId
	let largestArmyPlayerId = state.largestArmyPlayerId

	let maxRoad = 0
	for (const p of state.playerStates) {
		const len = computeRoadLength(state, p.userId)
		if (len >= LONGEST_ROAD_MIN && len > maxRoad) {
			maxRoad = len
			longestRoadPlayerId = p.userId
		}
	}

	let maxKnights = 0
	for (const p of state.playerStates) {
		if (p.knightsPlayed >= LARGEST_ARMY_MIN && p.knightsPlayed > maxKnights) {
			maxKnights = p.knightsPlayed
			largestArmyPlayerId = p.userId
		}
	}

	return { ...state, longestRoadPlayerId, largestArmyPlayerId }
}

/** Only the player who just ended their turn can win; VP is not earned on others' turns. */
function checkWinner(state: GameState, endedPlayerId: UserId): GameState {
	if (!playerMeetsVictoryThreshold(state, endedPlayerId)) return state
	return enterFinishedState(state, endedPlayerId)
}

/** Advance turn after player end. */
export function advanceTurnAfterPlayerEnd(state: GameState, playerId: UserId): GameState {
	const nextIndex = (state.currentPlayerIndex + 1) % state.playerStates.length
	let next: GameState = removeOffersForPlayer(state, playerId)
	next = {
		...next,
		currentPlayerIndex: nextIndex,
		hasRolled: false,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
		pendingRobberMove: false,
		roadBuildingPending: null,
		playerStates: next.playerStates.map(p => ({
			...p,
			devCards: p.devCards.map(c => ({
				...c,
				playedThisTurn: false,
				playable: c.playable || c.type !== "victory_point",
			})),
		})),
	}

	next = appendTurnSeparator(next)
	next = updateBonuses(next)
	next = checkWinner(next, playerId)
	if (next.phase === "playing") {
		next = withRollTimer(next)
	} else {
		next = clearTurnTimers(next)
	}
	return next
}

/** End the active player's turn when they reach the VP target mid-turn. */
export function tryAutoEndTurnForVictory(state: GameState): GameState {
	if (state.phase !== "playing") return state
	const current = getCurrentPlayer(state)
	if (!current || !playerMeetsVictoryThreshold(state, current.userId)) return state
	if (!canCompleteTurn(state, current.userId)) return state
	return advanceTurnAfterPlayerEnd(state, current.userId)
}
