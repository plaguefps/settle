import { createFileRoute } from "@tanstack/react-router"
import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { createAuth } from "@/lib/auth"

export const Route = createFileRoute("/api/ws/user")({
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
