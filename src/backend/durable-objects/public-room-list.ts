import type { PublicRoom } from "../../shared/game/protocol/room-registry"
import type { RoomSettings } from "../../shared/game/protocol/state/settings"
import type { GamePhase } from "../../shared/game/types"
import { asRoomId } from "../../shared/types/ids"

/** Whether GameRoomDO should POST /register to LobbyRegistryDO. */
export function shouldAdvertisePublicRoom(params: {
	isPublic: boolean
	phase: GamePhase
	playerCount: number
}): boolean {
	return params.isPublic && params.phase === "lobby" && params.playerCount > 0
}

/** Fields that determine whether/how a room appears in LobbyRegistry. */
export interface LobbyRegistryAdvertisementParams {
	roomId: string
	name: string
	hostName: string
	isPublic: boolean
	phase: GamePhase
	playerCount: number
	maxPlayers: number
	settings: RoomSettings
}

/**
 * Stable fingerprint of lobby-list fields that LobbyRegistry cares about.
 * Used so GameRoom only register/unregister when the public listing would change
 * (visibility, phase, player count, name, host, settings) — not on every play action.
 */
export function lobbyRegistryAdvertisementKey(params: LobbyRegistryAdvertisementParams): string {
	if (
		!shouldAdvertisePublicRoom({
			isPublic: params.isPublic,
			phase: params.phase,
			playerCount: params.playerCount,
		})
	) {
		return `unlisted:${params.roomId}`
	}

	return JSON.stringify({
		roomId: params.roomId,
		name: params.name,
		hostName: params.hostName,
		playerCount: params.playerCount,
		maxPlayers: params.maxPlayers,
		settings: params.settings,
	})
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
