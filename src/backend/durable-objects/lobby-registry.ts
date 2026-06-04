import type { PublicRoom } from "@/shared/game/protocol"
import type { RegisterRoomBody, UnregisterRoomBody } from "@/shared/game/protocol"
import { DurableObject, type Env } from "cloudflare:workers"
import { Effect, Option } from "effect"
import * as S from "effect/Schema"
import { shouldIncludeRegisteredPublicRoom } from "@/backend/durable-objects/public-room-list"
import { RoomIdSchema } from "@/shared/errors/lobby"
import { createEnvelope, parseMessage } from "@/shared/game/protocol"
import { RoomSettingsSchema } from "@/shared/game/protocol/state/settings"
import { wsSend, wsSendEnvelope } from "@/shared/game/protocol/ws"

const RegistryEntrySchema = S.Struct({
	roomId: RoomIdSchema,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
	updatedAt: S.Number,
})

type RegistryEntry = typeof RegistryEntrySchema.Type

const RegistryRoomsSchema = S.Record(S.String, RegistryEntrySchema)

const decodeRegistryRooms = S.decodeUnknownEffect(RegistryRoomsSchema)

/** Lobby registry do. */
export class LobbyRegistryDO extends DurableObject<Env> {
	private rooms = new Map<string, RegistryEntry>()

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		void ctx.blockConcurrencyWhile(async () => {
			const stored = await Effect.promise(() => ctx.storage.get("rooms")).pipe(
				Effect.flatMap(decodeRegistryRooms),
				Effect.map(stored => new Map(Object.entries(stored))),
				Effect.option,
				Effect.runPromise,
			)

			if (Option.isSome(stored)) this.rooms = stored.value
		})
	}

	async register(body: RegisterRoomBody): Promise<void> {
		if (body.playerCount < 1) {
			this.rooms.delete(body.roomId)
		} else {
			this.rooms.set(body.roomId, {
				...body,
				updatedAt: Date.now(),
			})
		}
		void this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
		this.broadcastPublicRooms()
	}

	async unregister(body: UnregisterRoomBody): Promise<void> {
		this.rooms.delete(body.roomId)
		void this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
		this.broadcastPublicRooms()
	}

	override async fetch(request: Request): Promise<Response> {
		if (request.headers.get("Upgrade") !== "websocket") {
			return new Response("Expected WebSocket", { status: 426 })
		}

		const pair = new WebSocketPair()
		const client = pair[0]!
		const server = pair[1]!
		this.ctx.acceptWebSocket(server)
		this.sendPublicRooms(server)

		return new Response(null, { status: 101, webSocket: client })
	}

	override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const text = typeof message === "string" ? message : new TextDecoder().decode(message)
		const envelope = parseMessage(text)
		if (!envelope) return

		if (envelope.name === "heartbeat") {
			Effect.runSync(wsSendEnvelope(ws, "event", "pong", {}))
		}
	}

	private buildPublicRoomList(): PublicRoom[] {
		return [...this.rooms.values()].filter(shouldIncludeRegisteredPublicRoom).map(r => ({
			roomId: r.roomId,
			name: r.name,
			hostName: r.hostName,
			playerCount: r.playerCount,
			maxPlayers: r.maxPlayers,
			settings: r.settings,
		}))
	}

	private sendPublicRooms(ws: WebSocket) {
		const list = this.buildPublicRoomList()
		Effect.runSync(wsSendEnvelope(ws, "event", "public_rooms", list))
	}

	private broadcastPublicRooms() {
		const list = this.buildPublicRoomList()
		const envelope = createEnvelope("event", "public_rooms", list)
		for (const ws of this.ctx.getWebSockets()) {
			wsSend(ws, envelope).pipe(Effect.runSync)
		}
	}
}
