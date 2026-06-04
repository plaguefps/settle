import handler, { createServerEntry } from "@tanstack/react-start/server-entry"

export { GameRoomDO } from "@/backend/durable-objects/game-room"
export { LobbyRegistryDO } from "@/backend/durable-objects/lobby-registry"
export { UserSessionDO } from "@/backend/durable-objects/user-session"

export default createServerEntry({
	fetch(request) {
		return handler.fetch(request)
	},
})
