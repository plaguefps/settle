import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"

function isActivePlayer(publicState: GamePublicState, userId: UserId): boolean {
	return publicState.phase === "playing" && publicState.currentPlayerId === userId
}

function hasRolledThisTurn(publicState: GamePublicState): boolean {
	return publicState.hasRolled
}

function anyPendingDiscard(publicState: GamePublicState): boolean {
	return publicState.pendingDiscard.length > 0
}

export function hasTurnBlockingPendingFromPublic(publicState: GamePublicState): boolean {
	return anyPendingDiscard(publicState) || publicState.pendingRobberMove
}

function roadBuildingBlocksPlayer(publicState: GamePublicState, userId: UserId): boolean {
	return publicState.roadBuildingPending?.userId === userId
}

export function canPlayingTurnBaseFromPublic(
	publicState: GamePublicState,
	userId: UserId,
): boolean {
	if (!isActivePlayer(publicState, userId)) return false
	if (anyPendingDiscard(publicState)) return false
	return true
}

export function canPlayingTurnFromPublic(publicState: GamePublicState, userId: UserId): boolean {
	if (!canPlayingTurnBaseFromPublic(publicState, userId)) return false
	if (publicState.pendingRobberMove) return false
	return true
}

export function canPostRollActionFromPublic(publicState: GamePublicState, userId: UserId): boolean {
	if (!canPlayingTurnFromPublic(publicState, userId)) return false
	if (!hasRolledThisTurn(publicState)) return false
	if (roadBuildingBlocksPlayer(publicState, userId)) return false
	return true
}

export function canCompleteTurnFromPublic(publicState: GamePublicState, userId: UserId): boolean {
	return canPostRollActionFromPublic(publicState, userId)
}

export function canRollDiceFromPublic(publicState: GamePublicState, userId: UserId): boolean {
	if (!canPlayingTurnFromPublic(publicState, userId)) return false
	if (hasRolledThisTurn(publicState)) return false
	return true
}

export function canPlayKnightDevCardFromPublic(
	publicState: GamePublicState,
	userId: UserId,
): boolean {
	if (!canPlayingTurnBaseFromPublic(publicState, userId)) return false
	if (roadBuildingBlocksPlayer(publicState, userId)) return false
	return true
}
