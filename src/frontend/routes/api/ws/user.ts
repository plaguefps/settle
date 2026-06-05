import { createFileRoute } from "@tanstack/react-router"
import { env } from "cloudflare:workers"
import { Exit } from "effect"
import { AuthRuntime } from "@/backend/services/layers"
import { getSessionForRequest } from "@/shared/lib/session"

export const Route = createFileRoute("/api/ws/user")({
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

				const url = new URL(request.url)
				url.searchParams.set("userId", session.value.user.id)
				url.searchParams.set("displayName", session.value.user.name)

				const id = env.USER_SESSION.idFromName(session.value.user.id)
				const stub = env.USER_SESSION.get(id)
				return stub.fetch(new Request(url, request))
			},
		},
	},
})
