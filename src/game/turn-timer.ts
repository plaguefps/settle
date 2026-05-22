import type { GameState } from "./state/types"
import { getCurrentPlayer } from "./state/types"

/** Time to roll before the server auto-rolls for the active player. */
export const DICE_ROLL_TIMER_MS = 5_000

/** Time after rolling to build, trade, and resolve robber before auto-ending the turn. */
export const TURN_ACTION_TIMER_MS = 45_000

export type TurnTimerKind = "roll" | "action"

export function withRollTimer(state: GameState, now = Date.now()): GameState {
	return {
		...state,
		turnRollDeadlineMs: now + DICE_ROLL_TIMER_MS,
		turnActionDeadlineMs: null,
	}
}

export function withActionTimer(state: GameState, now = Date.now()): GameState {
	return {
		...state,
		turnRollDeadlineMs: null,
		turnActionDeadlineMs: now + TURN_ACTION_TIMER_MS,
	}
}

export function clearTurnTimers(state: GameState): GameState {
	return {
		...state,
		turnRollDeadlineMs: null,
		turnActionDeadlineMs: null,
	}
}

export function getTurnTimerKind(state: GameState): TurnTimerKind | null {
	if (state.phase !== "playing") return null
	if (state.pendingDiscard.length > 0) return null
	if (!state.hasRolled) return "roll"
	if (state.turnActionDeadlineMs != null) return "action"
	return null
}

export function getTurnTimerDeadline(state: GameState): number | null {
	const kind = getTurnTimerKind(state)
	if (!kind) return null
	if (kind === "roll") return state.turnRollDeadlineMs
	return state.turnActionDeadlineMs
}

/** First legal hex for an automatic robber move (not the current robber hex). */
export function pickAutoRobberHex(state: GameState): number | null {
	const board = state.board
	if (!board) return null
	for (let hexId = 0; hexId < board.hexes.length; hexId++) {
		if (hexId !== board.robberHexId) return hexId
	}
	return null
}

export function canAutoEndTurn(state: GameState): boolean {
	if (state.phase !== "playing" || !state.hasRolled) return false
	if (state.pendingDiscard.length > 0) return false
	if (state.pendingRobberMove) return false
	return Boolean(getCurrentPlayer(state))
}

export function autoTurnAction(
	state: GameState,
): { type: "roll_dice" } | { type: "end_turn" } | { type: "move_robber"; hexId: number } | null {
	const current = getCurrentPlayer(state)
	if (!current || state.phase !== "playing") return null

	if (!state.hasRolled && state.pendingDiscard.length === 0) {
		return { type: "roll_dice" }
	}

	if (state.pendingRobberMove && state.pendingDiscard.length === 0) {
		const hexId = pickAutoRobberHex(state)
		if (hexId == null) return null
		return { type: "move_robber", hexId }
	}

	if (canAutoEndTurn(state)) {
		return { type: "end_turn" }
	}

	return null
}
