import { Result } from "better-result"
import { DurableObject } from "cloudflare:workers"
import { appErrorResponse } from "@/errors/serialize"
import {
	createEnvelope,
	type PendingReconnectRoom,
	notifyBodySchema,
	parseMessage,
	pendingReconnectRoomSchema,
} from "@/game/protocol/messages"
import { parseRequestBody } from "@/lib/parse-request-body"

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
	private static readonly pendingReconnectStorageKey = "pendingReconnectRoom:v1"

	private displayName = ""

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url)

		if (url.pathname === "/notify" && request.method === "POST") {
			const bodyResult = await parseRequestBody(request, notifyBodySchema, "Invalid notify body")
			if (Result.isError(bodyResult)) return appErrorResponse(bodyResult.error)
			const body = bodyResult.value

			if (body.type === "room_disconnected") {
				await this.setPendingReconnectRoom(body.payload)
			} else if (body.type === "room_reconnected" || body.type === "room_kicked") {
				await this.clearPendingReconnectRoom(body.payload.roomId)
			}

			this.broadcastEvent(body.type, body.payload)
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

		const pendingRoom = await this.getPendingReconnectRoom()
		if (pendingRoom) {
			Result.try(() =>
				server.send(JSON.stringify(createEnvelope("event", "pending_room", pendingRoom))),
			)
		}

		return new Response(null, { status: 101, webSocket: client })
	}

	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const text = typeof message === "string" ? message : new TextDecoder().decode(message)
		const envelope = parseMessage(text)
		if (!envelope) return

		if (envelope.name === "heartbeat") {
			Result.try(() => ws.send(JSON.stringify(createEnvelope("event", "pong", {}))))
		}
	}

	async webSocketClose(_ws: WebSocket): Promise<void> {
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

	private broadcastEvent(type: string, payload: unknown) {
		for (const ws of this.ctx.getWebSockets()) {
			Result.try(() => ws.send(JSON.stringify(createEnvelope("event", type, payload))))
		}
	}

	private async getPendingReconnectRoom(): Promise<PendingReconnectRoom | null> {
		const raw = await this.ctx.storage.get<unknown>(UserSessionDO.pendingReconnectStorageKey)
		const parsed = pendingReconnectRoomSchema.safeParse(raw)
		return parsed.success ? parsed.data : null
	}

	private async setPendingReconnectRoom(room: PendingReconnectRoom) {
		await this.ctx.storage.put(UserSessionDO.pendingReconnectStorageKey, room)
	}

	private async clearPendingReconnectRoom(roomId: string) {
		const pending = await this.getPendingReconnectRoom()
		if (pending?.roomId === roomId) {
			await this.ctx.storage.delete(UserSessionDO.pendingReconnectStorageKey)
		}
	}
}
