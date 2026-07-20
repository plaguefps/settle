import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { appendLog } from "@/shared/game/core/game-log"

/** Marks `userId` disconnected, or returns `null` when already listed. */
export function withPlayerDisconnected(state: GameState, userId: UserId): GameState | null {
	if (state.disconnectedUserIds.includes(userId)) return null
	return {
		...appendLog(state, { kind: "player_disconnected", userId }),
		disconnectedUserIds: [...state.disconnectedUserIds, userId],
	}
}

/** Applies {@link withPlayerDisconnected} for each id; returns only newly marked users. */
export function withPlayersDisconnected(
	state: GameState,
	userIds: readonly UserId[],
): { state: GameState; newlyDisconnected: UserId[] } {
	let next = state
	const newlyDisconnected: UserId[] = []
	for (const userId of userIds) {
		const updated = withPlayerDisconnected(next, userId)
		if (!updated) continue
		next = updated
		newlyDisconnected.push(userId)
	}
	return { state: next, newlyDisconnected }
}
