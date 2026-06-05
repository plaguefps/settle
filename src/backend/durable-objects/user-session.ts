import { DurableObject, type Env } from "cloudflare:workers"
import { Effect, Option } from "effect"
import * as S from "effect/Schema"
import {
	type NotifyBody,
	type PendingReconnectRoom,
	PendingReconnectRoomSchema,
	parseMessage,
} from "@/shared/game/protocol"
import { wsSendEnvelope } from "@/shared/game/protocol/ws"

const decodePendingReconnectRoom = S.decodeUnknownEffect(PendingReconnectRoomSchema)

type SessionAttachment = {
	userId: string
	displayName: string
}

/** User session do. */
export class UserSessionDO extends DurableObject<Env> {
	private readonly pendingReconnectStorageKey = "pendingReconnectRoom:v1"

	async notify(body: NotifyBody) {
		return Effect.gen({ self: this }, function* () {
			switch (body.type) {
				case "room_disconnected":
					this.setPendingReconnectRoom(body.payload)
					break
				case "room_reconnected":
				case "room_kicked":
					yield* this.clearPendingReconnectRoom(body.payload.roomId)
					break
			}

			yield* this.broadcastEvent(body.type, body.payload)
		}).pipe(Effect.runPromise)
	}

	override async fetch(request: Request): Promise<Response> {
		return Effect.gen({ self: this }, function* () {
			if (request.headers.get("Upgrade") !== "websocket") {
				return new Response("Expected WebSocket", { status: 426 })
			}

			const url = new URL(request.url)
			const userId = url.searchParams.get("userId") ?? ""
			const displayName = url.searchParams.get("displayName") ?? "Player"

			const pair = new WebSocketPair()
			const client = pair[0]!
			const server = pair[1]!
			this.ctx.acceptWebSocket(server)
			server.serializeAttachment({ userId, displayName } satisfies SessionAttachment)

			this.ctx.storage.kv.put("online", true)
			yield* wsSendEnvelope(server, "event", "connected", { userId })

			const pendingRoom = yield* this.getPendingReconnectRoom()
			if (Option.isSome(pendingRoom)) {
				yield* wsSendEnvelope(server, "event", "pending_room", pendingRoom.value)
			}

			return new Response(null, { status: 101, webSocket: client })
		}).pipe(Effect.runPromise)
	}

	override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
		return Effect.gen({ self: this }, function* () {
			const text = typeof message === "string" ? message : new TextDecoder().decode(message)
			const envelope = parseMessage(text)
			if (!envelope) return

			if (envelope.name === "heartbeat") {
				yield* wsSendEnvelope(ws, "event", "pong", {})
			}
		}).pipe(Effect.runPromise)
	}

	override webSocketClose(_ws: WebSocket) {
		this.ctx.storage.kv.put("online", false)
	}

	private broadcastEvent(type: string, payload: unknown) {
		return Effect.gen({ self: this }, function* () {
			yield* Effect.forEach(
				this.ctx.getWebSockets(),
				ws => wsSendEnvelope(ws, "event", type, payload),
				{ concurrency: "unbounded", discard: true },
			)
		})
	}

	private getPendingReconnectRoom() {
		return Effect.gen({ self: this }, function* () {
			const raw = this.ctx.storage.kv.get(this.pendingReconnectStorageKey)
			return yield* decodePendingReconnectRoom(raw).pipe(Effect.option)
		})
	}

	private setPendingReconnectRoom(room: PendingReconnectRoom) {
		this.ctx.storage.kv.put(this.pendingReconnectStorageKey, room)
	}

	private clearPendingReconnectRoom(roomId: string) {
		return Effect.gen({ self: this }, function* () {
			const pending = yield* this.getPendingReconnectRoom()
			if (pending.valueOrUndefined?.roomId === roomId) {
				this.ctx.storage.kv.delete(this.pendingReconnectStorageKey)
			}
		})
	}
}
