import type { PublicRoom } from "../../shared/game/protocol/room-registry"
import type { RoomSettings } from "../../shared/game/protocol/state/settings"
import type { GamePhase } from "../../shared/game/types"
import { asRoomId } from "../../shared/types/ids"

export function shouldAdvertisePublicRoom(params: {
	isPublic: boolean
	phase: GamePhase
	playerCount: number
}): boolean {
	return params.isPublic && params.phase === "lobby" && params.playerCount > 0
}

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

export function shouldIncludeRegisteredPublicRoom(entry: {
	playerCount: number
	maxPlayers: number
}): boolean {
	return entry.playerCount > 0 && entry.playerCount < entry.maxPlayers
}

export type RegistryRoomRow = {
	roomId: string
	name: string
	hostName: string
	playerCount: number
	maxPlayers: number
	settings: RoomSettings
}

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
