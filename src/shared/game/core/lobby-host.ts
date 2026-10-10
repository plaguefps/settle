import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"

export function resolveHostIdOnJoin(
	state: Pick<GameState, "hostId" | "players">,
	userId: UserId,
): UserId {
	if (userId === state.hostId) return userId
	if (!state.players.some(p => p.userId === state.hostId)) return userId
	return state.hostId
}

export function withProjectedPlayerHostFlags<T extends { userId: UserId; isHost: boolean }>(
	players: readonly T[],
	hostId: UserId,
): T[] {
	return players.map(p => ({ ...p, isHost: p.userId === hostId }))
}
