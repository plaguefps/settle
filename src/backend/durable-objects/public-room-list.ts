import type { GamePhase } from "@/shared/game/types"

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
