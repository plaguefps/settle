import type { GamePhase } from "@/shared/game/types"

/** Delay before a lobby WebSocket close removes the seat (covers remount/HMR reconnect races). */
export const LOBBY_LEAVE_GRACE_MS = 1_000

/** Advances the per-user leave generation (also used to cancel a pending leave). */
export function nextLobbyLeaveGeneration(current: number | undefined): number {
	return (current ?? 0) + 1
}

export type LobbyLeaveFinalizeAction = "leave_seat" | "skip"

/**
 * Single decision after the grace sleep: generation cancel, reconnect, and phase.
 * If the match started during the grace window, skip — {@link LobbyPresence.onLeftLobbyPhase}
 * already marked the seat disconnected.
 */
export function resolveLobbyLeaveFinalize(
	scheduledGeneration: number,
	currentGeneration: number | undefined,
	phase: GamePhase | undefined,
	stillConnected: boolean,
): LobbyLeaveFinalizeAction {
	if (stillConnected) return "skip"
	if (currentGeneration !== scheduledGeneration) return "skip"
	if (phase !== "lobby") return "skip"
	return "leave_seat"
}
