import type { GameState } from "./state/types"
import { getPlayersOnHex } from "./rules/validators"
import { getCurrentPlayer } from "./state/types"

/** Ways to roll each production number on two dice (out of 36). */
const DICE_ROLL_WEIGHT: Record<number, number> = {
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

export function diceRollWeight(number: number | null): number {
	if (number == null) return 0
	return DICE_ROLL_WEIGHT[number] ?? 0
}

/**
 * Higher = better robber target: likely roll × opponent count × their production value.
 * Returns null when the hex is illegal or only the active player occupies it.
 */
export function scoreRobberHexImpact(
	state: GameState,
	hexId: number,
	thiefId: string,
): number | null {
	const board = state.board
	if (!board || hexId === board.robberHexId) return null

	const weight = diceRollWeight(board.hexes[hexId]?.number ?? null)
	if (weight === 0) return null

	const opponents = getPlayersOnHex(state, hexId).filter(o => o.playerId !== thiefId)
	if (opponents.length === 0) return null

	const production = opponents.reduce((sum, o) => sum + o.amount, 0)
	return weight * opponents.length * production
}

/** Best hex to block: high roll odds, multiple opponents, excluding the active player. */
export function pickAutoRobberHex(state: GameState): number | null {
	const thiefId = getCurrentPlayer(state)?.userId
	const board = state.board
	if (!thiefId || !board) return null

	let bestHex: number | null = null
	let bestScore = -1

	for (let hexId = 0; hexId < board.hexes.length; hexId++) {
		const score = scoreRobberHexImpact(state, hexId, thiefId)
		if (score == null || score <= bestScore) continue
		bestScore = score
		bestHex = hexId
	}

	if (bestHex != null) return bestHex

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
