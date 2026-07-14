import type { PublicRoom, RoomRef } from "@/shared/game/protocol"

/** Agent-level state for the global lobby registry DO. */
export type LobbyRegistryState = {
	rooms: PublicRoom[]
}

/** Agent-level state for a per-user session DO. */
export type UserSessionState = {
	/** Last successfully claimed room membership (lobby or in-game). */
	activeRoom: RoomRef | null
	/** Soft-disconnect reconnect offer for an in-progress match. */
	pendingRoom: RoomRef | null
}
