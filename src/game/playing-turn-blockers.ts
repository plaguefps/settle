import type { GamePublicState } from "./protocol/messages"

function isActivePlayer(publicState: GamePublicState, userId: string): boolean {
	return publicState.phase === "playing" && publicState.currentPlayerId === userId
}

function hasRolledThisTurn(publicState: GamePublicState): boolean {
	return publicState.lastDice !== null
}

function discardOrRobberBlocks(publicState: GamePublicState, userId: string): boolean {
	if (publicState.pendingDiscard.includes(userId)) return true
	if (publicState.pendingRobberMove) return true
	return false
}

function roadBuildingBlocksPlayer(publicState: GamePublicState, userId: string): boolean {
	return publicState.roadBuildingPending?.userId === userId
}

/** Mirrors server `assertCanCompleteTurn` on public state. */
export function canCompleteTurnFromPublic(publicState: GamePublicState, userId: string): boolean {
	if (!isActivePlayer(publicState, userId)) return false
	if (!hasRolledThisTurn(publicState)) return false
	if (publicState.pendingDiscard.length > 0) return false
	if (publicState.pendingRobberMove) return false
	if (roadBuildingBlocksPlayer(publicState, userId)) return false
	return true
}

/** Mirrors server `assertPostRollPlayingTurn` on public state. */
export function canPostRollActionFromPublic(publicState: GamePublicState, userId: string): boolean {
	if (!isActivePlayer(publicState, userId)) return false
	if (discardOrRobberBlocks(publicState, userId)) return false
	if (!hasRolledThisTurn(publicState)) return false
	if (roadBuildingBlocksPlayer(publicState, userId)) return false
	return true
}
