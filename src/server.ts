import handler, { createServerEntry } from "@tanstack/react-start/server-entry"

export { GameRoomDO } from "@/durable-objects/game-room"
export { LobbyRegistryDO } from "@/durable-objects/lobby-registry"
export { UserSessionDO } from "@/durable-objects/user-session"

export default createServerEntry({
	fetch(request) {
		return handler.fetch(request)
	},
})
