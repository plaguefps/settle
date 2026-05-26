import { Result } from "better-result"
import { DurableObject, type Env } from "cloudflare:workers"
import {
	createEnvelope,
	type NotifyBody,
	type PendingReconnectRoom,
	parseMessage,
	pendingReconnectRoomSchema,
} from "@/game/protocol/messages"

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
	private readonly pendingReconnectStorageKey = "pendingReconnectRoom:v1"

	private displayName = ""

	async notify(body: NotifyBody): Promise<void> {
		switch (body.type) {
			case "room_disconnected":
				await this.setPendingReconnectRoom(body.payload)
				break
			case "room_reconnected":
			case "room_kicked":
				await this.clearPendingReconnectRoom(body.payload.roomId)
				break
			case "room_invite":
				break
		}

		this.broadcastEvent(body.type, body.payload)
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get("Upgrade") !== "websocket") {
			return new Response("Expected WebSocket", { status: 426 })
		}

		const url = new URL(request.url)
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
		await stub.notify({
			type: "room_invite",
			payload: { fromUserId, roomId, roomName },
		})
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
		const raw = await this.ctx.storage.get<unknown>(this.pendingReconnectStorageKey)
		const parsed = pendingReconnectRoomSchema.safeParse(raw)
		return parsed.success ? parsed.data : null
	}

	private async setPendingReconnectRoom(room: PendingReconnectRoom) {
		await this.ctx.storage.put(this.pendingReconnectStorageKey, room)
	}

	private async clearPendingReconnectRoom(roomId: string) {
		const pending = await this.getPendingReconnectRoom()
		if (pending?.roomId === roomId) {
			await this.ctx.storage.delete(this.pendingReconnectStorageKey)
		}
	}
}
