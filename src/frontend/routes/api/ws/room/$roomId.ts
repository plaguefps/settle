import { createFileRoute } from "@tanstack/react-router"
import { getCfEnv } from "@/backend/cf-env"
import { requireSession } from "@/shared/lib/session"

/** Route. */
export const Route = createFileRoute("/api/ws/room/$roomId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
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

				const id = cfEnv.GAME_ROOM.idFromName(params.roomId)
				const stub = cfEnv.GAME_ROOM.get(id)
				return stub.fetch(new Request(url, request))
			},
		},
	},
})
