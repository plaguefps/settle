import { createFileRoute } from "@tanstack/react-router"
import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { createAuth } from "@/lib/auth"

export const Route = createFileRoute("/api/ws/lobby")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const upgradeHeader = request.headers.get("Upgrade")
				if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
					return new Response("Expected Upgrade: websocket", { status: 426 })
				}

				const cfEnv = getCfEnv()
				const auth = createAuth(createDb(cfEnv.DB))
				const session = await auth.api.getSession({ headers: request.headers })
				if (!session?.user) {
					return new Response("Unauthorized", { status: 401 })
				}

				const registryId = cfEnv.LOBBY_REGISTRY.idFromName("global")
				const stub = cfEnv.LOBBY_REGISTRY.get(registryId)
				return stub.fetch(new Request(request.url, request))
			},
		},
	},
})
