import { createFileRoute } from "@tanstack/react-router"
import { getCfEnv } from "@/backend/cf-env"
import { requireSession } from "@/shared/lib/session"

/** Route. */
export const Route = createFileRoute("/api/ws/lobby")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const upgradeHeader = request.headers.get("Upgrade")
				if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
					return new Response("Expected Upgrade: websocket", { status: 426 })
				}

				const session = await requireSession(request)
				if (!session) {
					return new Response("Unauthorized", { status: 401 })
				}

				const cfEnv = getCfEnv()
				const registryId = cfEnv.LOBBY_REGISTRY.idFromName("global")
				const stub = cfEnv.LOBBY_REGISTRY.get(registryId)
				return stub.fetch(new Request(request.url, request))
			},
		},
	},
})
