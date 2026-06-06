import handler, { createServerEntry } from "@tanstack/react-start/server-entry"
import { env } from "cloudflare:workers"
import { routeAuthenticatedAgentRequest } from "@/backend/agent-routing"

export { GameRoom } from "@/backend/durable-objects/game-room"
export { LobbyRegistry } from "@/backend/durable-objects/lobby-registry"
export { UserSession } from "@/backend/durable-objects/user-session"

export default createServerEntry({
	async fetch(request) {
		const url = new URL(request.url)
		if (url.pathname.startsWith("/agents/")) {
			const agentResponse = await routeAuthenticatedAgentRequest(request, env)
			if (agentResponse) return agentResponse
			return new Response("Not found", { status: 404 })
		}
		return handler.fetch(request)
	},
})
