import type { GamePhase } from "@/shared/game/types"

export const LOBBY_LEAVE_GRACE_MS = 1_000

export function nextLobbyLeaveGeneration(current: number | undefined): number {
	return (current ?? 0) + 1
}

export type LobbyLeaveFinalizeAction = "leave_seat" | "skip"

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
