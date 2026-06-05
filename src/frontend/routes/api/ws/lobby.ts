import { createFileRoute } from "@tanstack/react-router"
import { env } from "cloudflare:workers"
import { Exit } from "effect"
import { AuthRuntime } from "@/backend/services/layers"
import { getSessionForRequest } from "@/shared/lib/session"

export const Route = createFileRoute("/api/ws/lobby")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const upgradeHeader = request.headers.get("Upgrade")
				if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
					return new Response("Expected Upgrade: websocket", { status: 426 })
				}

				const session = await getSessionForRequest(request).pipe(AuthRuntime.runPromiseExit)
				if (Exit.isFailure(session)) {
					return new Response("Unauthorized", { status: 401 })
				}

				const registryId = env.LOBBY_REGISTRY.idFromName("global")
				const stub = env.LOBBY_REGISTRY.get(registryId)
				return stub.fetch(request)
			},
		},
	},
})
