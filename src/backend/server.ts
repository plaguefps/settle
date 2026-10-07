import handler, { createServerEntry } from "@tanstack/react-start/server-entry"
import { env } from "cloudflare:workers"
import { routeAgentRequestWithIdentity } from "@/backend/agent-routing"

export { GameRoom } from "@/backend/durable-objects/game-room"
export { UserSession } from "@/backend/durable-objects/user-session"

export default createServerEntry({
	async fetch(request) {
		const url = new URL(request.url)
		if (url.pathname === "/ws/lobby") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response("Expected WebSocket", { status: 426 })
			}
			return env.LOBBY_REGISTRY.getByName("global").fetch(request)
		}
		if (url.pathname.startsWith("/agents/")) {
			const agentResponse = await routeAgentRequestWithIdentity(request, env)
			if (agentResponse) return agentResponse
			return new Response("Not found", { status: 404 })
		}
		return handler.fetch(request)
	},
})
