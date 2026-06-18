import type { GameState, PlayerState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect, Exit } from "effect"
import { InvalidActionError, NotYourTurnError, WrongPhaseError } from "@/shared/errors/game"
import { getCurrentPlayer, getPlayerState } from "@/shared/game/core/state-types"
import { userIdToPlayerId } from "@/shared/types/ids"

/** Playing turn context. */
export type PlayingTurnContext = { state: GameState; ps: PlayerState }

/** True while any player still owes a discard (blocks normal turn actions). */
export function hasPendingDiscards(state: GameState): boolean {
	return state.pendingDiscard.length > 0
}

function discardBlocksTurnActions(state: GameState): string | null {
	if (hasPendingDiscards(state)) return "Pending discards"
	return null
}

/** Robber blocks turn actions. */
export function robberBlocksTurnActions(state: GameState): string | null {
	if (state.pendingRobberMove ?? false) return "Must move robber"
	return null
}

/** Phase, turn ownership, and pending discards — no robber gate. */
export function assertPlayingTurnBase(state: GameState, playerId: UserId, action: string) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") {
			return yield* new WrongPhaseError({ expected: "playing", actual: state.phase })
		}
		const ps = getPlayerState(state, playerId)
		if (!ps || getCurrentPlayer(state)?.userId !== playerId) {
			return yield* new NotYourTurnError({ playerId: userIdToPlayerId(playerId) })
		}
		const blocked = discardBlocksTurnActions(state)
		if (blocked) {
			return yield* new InvalidActionError({ action, reason: blocked, phase: state.phase })
		}
		return { state, ps }
	})
}

/** Asserts playing turn including robber gate. */
export function assertPlayingTurn(state: GameState, playerId: UserId, action: string) {
	return Effect.gen(function* () {
		const ctx = yield* assertPlayingTurnBase(state, playerId, action)
		const blocked = robberBlocksTurnActions(state)
		if (blocked) {
			return yield* new InvalidActionError({ action, reason: blocked, phase: state.phase })
		}
		return ctx
	})
}

function assertPostRollChecks(
	state: GameState,
	playerId: UserId,
	action: string,
	roadBuildingReason: string,
) {
	return Effect.gen(function* () {
		if (!state.hasRolled) {
			return yield* new InvalidActionError({
				action,
				reason: "Must roll first",
				phase: state.phase,
			})
		}
		if (state.roadBuildingPending?.userId === playerId) {
			return yield* new InvalidActionError({
				action,
				reason: roadBuildingReason,
				phase: state.phase,
			})
		}
	})
}

function assertPostRollGate(
	state: GameState,
	playerId: UserId,
	action: string,
	roadBuildingReason: string,
) {
	return Effect.gen(function* () {
		const ctx = yield* assertPlayingTurn(state, playerId, action)
		yield* assertPostRollChecks(state, playerId, action, roadBuildingReason)
		return ctx
	})
}

/** Asserts post-roll playing turn. */
export function assertPostRollPlayingTurn(state: GameState, playerId: UserId, action: string) {
	return assertPostRollGate(state, playerId, action, "Must finish Road Building")
}

/** Asserts the active player may end the turn. */
export function assertCanCompleteTurn(state: GameState, playerId: UserId, action = "end_turn") {
	return assertPostRollGate(state, playerId, action, "Must build Road Building roads").pipe(
		Effect.asVoid,
	)
}

/** True when complete turn. */
export function canCompleteTurn(state: GameState, playerId: UserId): boolean {
	return assertCanCompleteTurn(state, playerId).pipe(Effect.runSyncExit, Exit.isSuccess)
}

/** Asserts the active player may roll dice this turn. */
export function assertCanRollDice(state: GameState, playerId: UserId) {
	return Effect.gen(function* () {
		const ctx = yield* assertPlayingTurn(state, playerId, "roll_dice")
		if (state.hasRolled) {
			return yield* new InvalidActionError({
				action: "roll_dice",
				reason: "Already rolled",
				phase: state.phase,
			})
		}
		return ctx
	})
}

/** True when the active player may roll dice this turn. */
export function canRollDice(state: GameState, playerId: UserId): boolean {
	return assertCanRollDice(state, playerId).pipe(Effect.runSyncExit, Exit.isSuccess)
}

/** Runs `fn` after playing-turn guards pass. */
export function withPlayingTurn<E, R>(
	state: GameState,
	playerId: UserId,
	action: string,
	fn: (ctx: PlayingTurnContext) => Effect.Effect<GameState, E, R>,
) {
	return assertPlayingTurn(state, playerId, action).pipe(Effect.flatMap(fn))
}

/** Runs `fn` after post-roll playing-turn guards pass. */
export function withPostRollPlayingTurn<E, R>(
	state: GameState,
	playerId: UserId,
	action: string,
	fn: (ctx: PlayingTurnContext) => Effect.Effect<GameState, E, R>,
) {
	return assertPostRollPlayingTurn(state, playerId, action).pipe(Effect.flatMap(fn))
}
