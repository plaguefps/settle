import { Result } from "better-result"
import {
	invalidActionError,
	type InvalidActionError,
	type NotYourTurnError,
	notYourTurnError,
	type WrongPhaseError,
	wrongPhaseError,
} from "@/errors/game"
import { removeOffersForPlayer } from "../rules/trade"
import { clearTurnTimers, withRollTimer } from "../turn-timer"
import { DEFAULT_VP_TO_WIN, LARGEST_ARMY_MIN, LONGEST_ROAD_MIN } from "../types"
import { appendTurnSeparator } from "./game-log"
import { computeRoadLength, computeTotalVP, getCurrentPlayer, type GameState } from "./types"

function playerMeetsVictoryThreshold(state: GameState, userId: string): boolean {
	const vpTarget = state.settings.victoryPoints ?? DEFAULT_VP_TO_WIN
	return computeTotalVP(state, userId) >= vpTarget
}

export function assertCanCompleteTurn(
	state: GameState,
	playerId: string,
	action = "end_turn",
): Result<void, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const current = getCurrentPlayer(state)
	if (!current || current.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!state.hasRolled) {
		return Result.err(invalidActionError({ action, reason: "Must roll first", phase: state.phase }))
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({ action, reason: "Pending discards", phase: state.phase }),
		)
	}
	if (state.pendingRobberMove ?? false) {
		return Result.err(
			invalidActionError({ action, reason: "Must move robber", phase: state.phase }),
		)
	}
	if (state.roadBuildingPending?.userId === playerId) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Must build Road Building roads",
				phase: state.phase,
			}),
		)
	}
	return Result.ok(undefined)
}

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
function checkWinner(state: GameState, endedPlayerId: string): GameState {
	if (!playerMeetsVictoryThreshold(state, endedPlayerId)) return state
	return clearTurnTimers({ ...state, phase: "finished", winnerId: endedPlayerId })
}

export function advanceTurnAfterPlayerEnd(state: GameState, playerId: string): GameState {
	const nextIndex = (state.currentPlayerIndex + 1) % state.playerStates.length
	let next: GameState = removeOffersForPlayer(state, playerId)
	next = {
		...next,
		currentPlayerIndex: nextIndex,
		hasRolled: false,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
		lastDice: null,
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
	if (Result.isError(assertCanCompleteTurn(state, current.userId))) return state
	return advanceTurnAfterPlayerEnd(state, current.userId)
}
