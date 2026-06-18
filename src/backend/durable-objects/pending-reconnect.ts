import type { GamePhase } from "@/shared/game/types"

/** Clears pending reconnect when a match transitions into finished phase. */
export function shouldClearPendingReconnectOnPhaseCommit(
	previousPhase: GamePhase | undefined,
	nextPhase: GamePhase,
): boolean {
	return nextPhase === "finished" && previousPhase !== undefined && previousPhase !== "finished"
}

/** Only active match phases reserve a seat for reconnect. */
export function shouldOfferPendingReconnectOnDisconnect(phase: GamePhase): boolean {
	return phase !== "lobby" && phase !== "finished"
}
