import handler, { createServerEntry } from "@tanstack/react-start/server-entry"

export { GameRoom } from "@/backend/durable-objects/game-room"
export { LobbyRegistry } from "@/backend/durable-objects/lobby-registry"
export { UserSession } from "@/backend/durable-objects/user-session"

export default createServerEntry({
	fetch(request) {
		return handler.fetch(request)
	},
})
