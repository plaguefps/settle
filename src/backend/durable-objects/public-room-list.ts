import type { PublicRoom } from "@/shared/game/protocol"
import type { RoomSettings } from "@/shared/game/protocol/state/settings"
import type { GamePhase } from "@/shared/game/types"
import { asRoomId } from "@/shared/types/ids"

/** Whether GameRoomDO should POST /register to LobbyRegistryDO. */
export function shouldAdvertisePublicRoom(params: {
	isPublic: boolean
	phase: GamePhase
	playerCount: number
}): boolean {
	return params.isPublic && params.phase === "lobby" && params.playerCount > 0
}

/** Whether a stored registry row should appear in lobby listings. */
export function shouldIncludeRegisteredPublicRoom(entry: {
	playerCount: number
	maxPlayers: number
}): boolean {
	return entry.playerCount > 0 && entry.playerCount < entry.maxPlayers
}

/** SQLite registry row shape used when building the public room browser list. */
export type RegistryRoomRow = {
	roomId: string
	name: string
	hostName: string
	playerCount: number
	maxPlayers: number
	settings: RoomSettings
}

/** Maps stored registry rows to joinable {@link PublicRoom} entries (used by LobbyRegistry.listRooms). */
export function registryRowsToPublicRooms(rows: RegistryRoomRow[]): PublicRoom[] {
	return rows.filter(shouldIncludeRegisteredPublicRoom).map(row => ({
		roomId: asRoomId(row.roomId),
		name: row.name,
		hostName: row.hostName,
		playerCount: row.playerCount,
		maxPlayers: row.maxPlayers,
		settings: row.settings,
	}))
}
