import { createFileRoute } from "@tanstack/react-router"
import { Exit } from "effect"
import { getCfEnv } from "@/backend/cf-env"
import { AuthRuntime } from "@/backend/services/layers"
import { getSessionForRequest } from "@/shared/lib/session"

/** Route. */
export const Route = createFileRoute("/api/ws/room/$roomId")({
	server: {
		handlers: {
			GET: async ({ request, params }) => {
				const upgradeHeader = request.headers.get("Upgrade")
				if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
					return new Response("Expected Upgrade: websocket", { status: 426 })
				}

				const session = await getSessionForRequest(request).pipe(AuthRuntime.runPromiseExit)
				if (Exit.isFailure(session)) {
					return new Response("Unauthorized", { status: 401 })
				}

				const cfEnv = getCfEnv()
				const url = new URL(request.url)
				url.searchParams.set("userId", session.value.user.id)
				url.searchParams.set("displayName", session.value.user.name)

				const id = cfEnv.GAME_ROOM.idFromName(params.roomId)
				const stub = cfEnv.GAME_ROOM.get(id)
				return stub.fetch(new Request(url, request))
			},
		},
	},
})
