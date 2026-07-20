import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"

/**
 * Host for a newly seated lobby player.
 * Keeps {@link GameState.hostId} when that seat is still present; otherwise the joiner claims host
 * (sole host left and rejoins, or first joiner into an empty room).
 */
export function resolveHostIdOnJoin(
	state: Pick<GameState, "hostId" | "players">,
	userId: UserId,
): UserId {
	if (userId === state.hostId) return userId
	if (!state.players.some(p => p.userId === state.hostId)) return userId
	return state.hostId
}

/** Projects seat `isHost` from {@link GameState.hostId} for client-visible lobby rows. */
export function withProjectedPlayerHostFlags<T extends { userId: UserId; isHost: boolean }>(
	players: readonly T[],
	hostId: UserId,
): T[] {
	return players.map(p => ({ ...p, isHost: p.userId === hostId }))
}
