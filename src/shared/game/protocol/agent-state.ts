import type { PendingReconnectRoom, PublicRoom } from "@/shared/game/protocol"

/** Agent-level state for the global lobby registry DO. */
export type LobbyRegistryState = {
	rooms: PublicRoom[]
}

/** Agent-level state for a per-user session DO. */
export type UserSessionState = {
	pendingRoom: PendingReconnectRoom | null
}
