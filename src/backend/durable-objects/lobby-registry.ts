import type { PublicRoom } from "@/shared/game/protocol"
import type { RegisterRoomBody, UnregisterRoomBody } from "@/shared/game/protocol"
import { DurableObject } from "cloudflare:workers"
import { eq } from "drizzle-orm"
import { drizzle, type DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite"
import { migrate } from "drizzle-orm/durable-sqlite/migrator"
import { Effect } from "effect"
import migrations from "@/backend/db/drizzle/lobby-registry/migrations"
import {
	lobbyRegistrySchema,
	registryRoom,
	type LobbyRegistrySchema,
} from "@/backend/db/lobby-registry/schema"
import { shouldIncludeRegisteredPublicRoom } from "@/backend/durable-objects/public-room-list"
import { createEnvelope, parseMessage } from "@/shared/game/protocol"
import { wsSend, wsSendEnvelope } from "@/shared/game/protocol/ws"

/** Lobby registry do. */
export class LobbyRegistryDO extends DurableObject<Env> {
	private readonly db: DrizzleSqliteDODatabase<LobbyRegistrySchema>

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		this.db = drizzle(ctx.storage, { schema: lobbyRegistrySchema })
		void ctx.blockConcurrencyWhile(async () => {
			await this.migrateLobbyRegistry()
		})
	}

	private async migrateLobbyRegistry() {
		await migrate(this.db, migrations)
	}

	register(body: RegisterRoomBody): void {
		if (body.playerCount < 1) {
			this.db.delete(registryRoom).where(eq(registryRoom.roomId, body.roomId)).run()
		} else {
			const updatedAt = Date.now()
			this.db
				.insert(registryRoom)
				.values({
					roomId: body.roomId,
					name: body.name,
					hostName: body.hostName,
					playerCount: body.playerCount,
					maxPlayers: body.maxPlayers,
					settings: body.settings,
					updatedAt,
				})
				.onConflictDoUpdate({
					target: registryRoom.roomId,
					set: {
						name: body.name,
						hostName: body.hostName,
						playerCount: body.playerCount,
						maxPlayers: body.maxPlayers,
						settings: body.settings,
						updatedAt,
					},
				})
				.run()
		}
		this.broadcastPublicRooms()
	}

	unregister(body: UnregisterRoomBody): void {
		this.db.delete(registryRoom).where(eq(registryRoom.roomId, body.roomId)).run()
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
		return this.db
			.select()
			.from(registryRoom)
			.all()
			.filter(shouldIncludeRegisteredPublicRoom)
			.map(row => ({
				roomId: row.roomId,
				name: row.name,
				hostName: row.hostName,
				playerCount: row.playerCount,
				maxPlayers: row.maxPlayers,
				settings: row.settings,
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
