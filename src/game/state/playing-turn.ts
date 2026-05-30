import type { AppError } from "@/errors"
import { Result } from "better-result"
import {
	invalidActionError,
	type InvalidActionError,
	type NotYourTurnError,
	notYourTurnError,
	type WrongPhaseError,
	wrongPhaseError,
} from "@/errors/game"
import { getCurrentPlayer, getPlayerState, type GameState, type PlayerState } from "./types"

/** Playing turn context. */
export type PlayingTurnContext = { state: GameState; ps: PlayerState }

function discardBlocksTurnActions(state: GameState): string | null {
	if (state.pendingDiscard.length > 0) return "Pending discards"
	return null
}

/** Robber blocks turn actions. */
export function robberBlocksTurnActions(state: GameState): string | null {
	if (state.pendingRobberMove ?? false) return "Must move robber"
	return null
}

/** Phase, turn ownership, and pending discards — no robber gate. */
export function assertPlayingTurnBase(
	state: GameState,
	playerId: string,
	action: string,
): Result<PlayingTurnContext, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const ps = getPlayerState(state, playerId)
	if (!ps || getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	const blocked = discardBlocksTurnActions(state)
	if (blocked) {
		return Result.err(invalidActionError({ action, reason: blocked, phase: state.phase }))
	}
	return Result.ok({ state, ps })
}

/** Throws if playing turn is not satisfied. */
export function assertPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
): Result<PlayingTurnContext, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	const base = assertPlayingTurnBase(state, playerId, action)
	if (Result.isError(base)) return base
	const blocked = robberBlocksTurnActions(state)
	if (blocked) {
		return Result.err(invalidActionError({ action, reason: blocked, phase: state.phase }))
	}
	return base
}

function assertPostRollChecks(
	state: GameState,
	playerId: string,
	action: string,
	roadBuildingReason: string,
): Result<void, InvalidActionError> {
	if (!state.hasRolled) {
		return Result.err(invalidActionError({ action, reason: "Must roll first", phase: state.phase }))
	}
	if (state.roadBuildingPending?.userId === playerId) {
		return Result.err(
			invalidActionError({ action, reason: roadBuildingReason, phase: state.phase }),
		)
	}
	return Result.ok(undefined)
}

function assertPostRollGate(
	state: GameState,
	playerId: string,
	action: string,
	roadBuildingReason: string,
): Result<PlayingTurnContext, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	const turn = assertPlayingTurn(state, playerId, action)
	if (Result.isError(turn)) return turn
	const postRoll = assertPostRollChecks(state, playerId, action, roadBuildingReason)
	if (Result.isError(postRoll)) return Result.err(postRoll.error)
	return turn
}

/** Throws if post roll playing turn is not satisfied. */
export function assertPostRollPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
): Result<PlayingTurnContext, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	return assertPostRollGate(state, playerId, action, "Must finish Road Building")
}

/** Throws if can complete turn is not satisfied. */
export function assertCanCompleteTurn(
	state: GameState,
	playerId: string,
	action = "end_turn",
): Result<void, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	const gate = assertPostRollGate(state, playerId, action, "Must build Road Building roads")
	if (Result.isError(gate)) return Result.err(gate.error)
	return Result.ok(undefined)
}

/** True when complete turn. */
export function canCompleteTurn(state: GameState, playerId: string): boolean {
	return Result.isOk(assertCanCompleteTurn(state, playerId))
}

/** With playing turn. */
export function withPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
	fn: (ctx: PlayingTurnContext) => Result<GameState, AppError>,
): Result<GameState, AppError> {
	const played = assertPlayingTurn(state, playerId, action)
	if (Result.isError(played)) return Result.err(played.error)
	return fn(played.value)
}

/** With post roll playing turn. */
export function withPostRollPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
	fn: (ctx: PlayingTurnContext) => Result<GameState, AppError>,
): Result<GameState, AppError> {
	const played = assertPostRollPlayingTurn(state, playerId, action)
	if (Result.isError(played)) return Result.err(played.error)
	return fn(played.value)
}
