import type { GamePhase } from "@/shared/game/types"

/** Clears pending reconnect when a match transitions into finished phase. */
export function shouldClearPendingReconnectOnPhaseCommit(
	previousPhase: GamePhase | undefined,
	nextPhase: GamePhase,
): boolean {
	return nextPhase === "finished" && previousPhase !== undefined && previousPhase !== "finished"
}

/** Membership side-effect when the last socket for a user disconnects. */
export type DisconnectMembershipAction = "pending-reconnect" | "release"

/**
 * Single disconnect-membership policy for socket-close detach.
 * Active matches keep the claim and offer reconnect; lobby/finished release membership.
 */
export function disconnectMembershipAction(phase: GamePhase): DisconnectMembershipAction {
	switch (phase) {
		case "lobby":
		case "finished":
			return "release"
		case "setup":
		case "playing":
			return "pending-reconnect"
		default: {
			const _exhaustive: never = phase
			return _exhaustive
		}
	}
}
