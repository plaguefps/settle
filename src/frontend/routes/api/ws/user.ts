import { createFileRoute } from "@tanstack/react-router"
import { getCfEnv } from "@/backend/cf-env"
import { requireSession } from "@/shared/lib/session"

/** Route. */
export const Route = createFileRoute("/api/ws/user")({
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
				const url = new URL(request.url)
				url.searchParams.set("userId", session.user.id)
				url.searchParams.set("displayName", session.user.name)

				const id = cfEnv.USER_SESSION.idFromName(session.user.id)
				const stub = cfEnv.USER_SESSION.get(id)
				return stub.fetch(new Request(url, request))
			},
		},
	},
})
