import { DurableObject } from "cloudflare:workers"
import { appErrorResponse } from "@/errors/serialize"
import { createEnvelope, notifyBodySchema, parseMessage } from "@/game/protocol/messages"
import { parseRequestBody } from "@/lib/parse-request-body"
import { Result } from "better-result"

type Env = {
	USER_SESSION: DurableObjectNamespace
	GAME_ROOM: DurableObjectNamespace
}

type SessionAttachment = {
	userId: string
	displayName: string
}

type FriendStatus = {
	userId: string
	displayName: string
	online: boolean
}

export class UserSessionDO extends DurableObject<Env> {
	private displayName = ""

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url)

		if (url.pathname === "/notify" && request.method === "POST") {
			const bodyResult = await parseRequestBody(request, notifyBodySchema, "Invalid notify body")
			if (Result.isError(bodyResult)) return appErrorResponse(bodyResult.error)
			const body = bodyResult.value
			for (const ws of this.ctx.getWebSockets()) {
				Result.try(() => ws.send(JSON.stringify(createEnvelope("event", body.type, body.payload))))
			}
			return Response.json({ ok: true })
		}

		if (request.headers.get("Upgrade") !== "websocket") {
			return new Response("Expected WebSocket", { status: 426 })
		}

		const userId = url.searchParams.get("userId") ?? ""
		const displayName = url.searchParams.get("displayName") ?? "Player"
		this.displayName = displayName

		const pair = new WebSocketPair()
		const client = pair[0]!
		const server = pair[1]!
		this.ctx.acceptWebSocket(server)
		server.serializeAttachment({ userId, displayName } satisfies SessionAttachment)

		await this.ctx.storage.put("online", true)
		Result.try(() => server.send(JSON.stringify(createEnvelope("event", "connected", { userId }))))

		return new Response(null, { status: 101, webSocket: client })
	}

	override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const text = typeof message === "string" ? message : new TextDecoder().decode(message)
		const envelope = parseMessage(text)
		if (!envelope) return

		if (envelope.name === "heartbeat") {
			Result.try(() => ws.send(JSON.stringify(createEnvelope("event", "pong", {}))))
		}
	}

	override async webSocketClose(_ws: WebSocket): Promise<void> {
		await this.ctx.storage.put("online", false)
	}

	async inviteFriend(fromUserId: string, friendId: string, roomId: string, roomName: string) {
		const friendDoId = this.env.USER_SESSION.idFromName(friendId)
		const stub = this.env.USER_SESSION.get(friendDoId)
		await stub.fetch(
			new Request("https://internal/notify", {
				method: "POST",
				body: JSON.stringify({
					type: "room_invite",
					payload: { fromUserId, roomId, roomName },
				}),
			}),
		)
	}

	getFriendsOnline(): FriendStatus[] {
		return [{ userId: this.displayName, displayName: this.displayName, online: true }]
	}
}
