import handler, { createServerEntry } from "@tanstack/react-start/server-entry"
import { routeAgentRequest } from "agents"
import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { createAuth } from "@/lib/auth"

export { GameRoom, LobbyRegistry, UserSession } from "./server/durable-objects"

export default createServerEntry({
	async fetch(request) {
		const url = new URL(request.url)

		if (url.pathname.startsWith("/agents/")) {
			const env = getCfEnv()
			const auth = createAuth(createDb(env.DB))
			const session = await auth.api.getSession({ headers: request.headers })
			if (!session?.user) {
				return new Response("Unauthorized", { status: 401 })
			}

			url.searchParams.set("userId", session.user.id)
			url.searchParams.set("displayName", session.user.name ?? "Player")

			const authedRequest = new Request(url, request)
			const agentResponse = await routeAgentRequest(authedRequest, env)
			if (agentResponse) return agentResponse
		}

		return handler.fetch(request)
	},
})
