import handler, { createServerEntry } from "@tanstack/react-start/server-entry"
import { env } from "cloudflare:workers"
import { resolvePlayerIdentity } from "@/shared/server-functions/identity"

export default createServerEntry({
	async fetch(request) {
		const url = new URL(request.url)
		if (url.pathname === "/ws/session") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response("Expected WebSocket", { status: 426 })
			}
			const identity = await resolvePlayerIdentity(request)
			if (!identity) return new Response("Unauthorized", { status: 401 })
			return env.USER_SESSION.getByName(identity.userId).fetch(request)
		}
		if (url.pathname === "/ws/room") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response("Expected WebSocket", { status: 426 })
			}
			const identity = await resolvePlayerIdentity(request)
			if (!identity) return new Response("Unauthorized", { status: 401 })
			const roomId = url.searchParams.get("roomId")
			if (!roomId) return new Response("Missing room", { status: 400 })
			url.searchParams.set("userId", identity.userId)
			url.searchParams.set("displayName", identity.displayName)
			return env.GAME_ROOM.getByName(roomId).fetch(new Request(url, request))
		}
		if (url.pathname === "/ws/lobby") {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
				return new Response("Expected WebSocket", { status: 426 })
			}
			return env.LOBBY_REGISTRY.getByName("global").fetch(request)
		}
		return handler.fetch(request)
	},
})
