import type { GamePhase } from "@/shared/game/types"

export function shouldClearPendingReconnectOnPhaseCommit(
	previousPhase: GamePhase | undefined,
	nextPhase: GamePhase,
): boolean {
	return nextPhase === "finished" && previousPhase !== undefined && previousPhase !== "finished"
}

export function shouldOfferPendingReconnectOnDisconnect(phase: GamePhase): boolean {
	return phase !== "lobby" && phase !== "finished"
}
