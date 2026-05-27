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

export type PlayingTurnContext = { state: GameState; ps: PlayerState }

export type PlayingTurnOptions = {
	allowPendingRobber?: boolean
}

export function robberBlocksTurnActions(
	state: GameState,
	options?: PlayingTurnOptions,
): string | null {
	if (state.pendingDiscard.length > 0) return "Pending discards"
	if (!options?.allowPendingRobber && (state.pendingRobberMove ?? false)) {
		return "Must move robber"
	}
	return null
}

export function assertPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
	options?: PlayingTurnOptions,
): Result<PlayingTurnContext, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const ps = getPlayerState(state, playerId)
	if (!ps || getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	const blocked = robberBlocksTurnActions(state, options)
	if (blocked) {
		return Result.err(invalidActionError({ action, reason: blocked, phase: state.phase }))
	}
	return Result.ok({ state, ps })
}

export function withPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
	fn: (ctx: PlayingTurnContext) => Result<GameState, AppError>,
	options?: PlayingTurnOptions,
): Result<GameState, AppError> {
	const played = assertPlayingTurn(state, playerId, action, options)
	if (Result.isError(played)) return Result.err(played.error)
	return fn(played.value)
}
