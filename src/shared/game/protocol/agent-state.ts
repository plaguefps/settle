import type { PendingReconnectRoom, PublicRoom } from "@/shared/game/protocol"

export type LobbyRegistryState = {
	rooms: PublicRoom[]
}

export type UserSessionState = {
	pendingRoom: PendingReconnectRoom | null
}
