import type { PublicRoom } from "@/game/protocol/messages"
import type { RoomSettings } from "@/game/protocol/messages"
import { Result } from "better-result"
import { DurableObject, type Env } from "cloudflare:workers"
import { appErrorResponse } from "@/errors/serialize"
import {
	createEnvelope,
	parseMessage,
	registerRoomBodySchema,
	unregisterRoomBodySchema,
} from "@/game/protocol/messages"
import { parseRequestBody } from "@/lib/parse-request-body"

type RegistryEntry = {
	roomId: string
	name: string
	hostName: string
	playerCount: number
	maxPlayers: number
	settings: RoomSettings
	updatedAt: number
}

export class LobbyRegistryDO extends DurableObject<Env> {
	private rooms = new Map<string, RegistryEntry>()

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url)

		if (url.pathname === "/register" && request.method === "POST") {
			const bodyResult = await parseRequestBody(
				request,
				registerRoomBodySchema,
				"Invalid register body",
			)
			if (Result.isError(bodyResult)) return appErrorResponse(bodyResult.error)
			if (bodyResult.value.playerCount < 1) {
				this.rooms.delete(bodyResult.value.roomId)
			} else {
				this.rooms.set(bodyResult.value.roomId, {
					...bodyResult.value,
					updatedAt: Date.now(),
				})
			}
			await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
			this.broadcastPublicRooms()
			return Response.json({ ok: true })
		}

		if (url.pathname === "/unregister" && request.method === "POST") {
			const bodyResult = await parseRequestBody(
				request,
				unregisterRoomBodySchema,
				"Invalid unregister body",
			)
			if (Result.isError(bodyResult)) return appErrorResponse(bodyResult.error)
			this.rooms.delete(bodyResult.value.roomId)
			await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
			this.broadcastPublicRooms()
			return Response.json({ ok: true })
		}

		if (url.pathname === "/list") {
			return Response.json(this.buildPublicRoomList())
		}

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

	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const text = typeof message === "string" ? message : new TextDecoder().decode(message)
		const envelope = parseMessage(text)
		if (!envelope) return

		if (envelope.name === "heartbeat") {
			Result.try(() => ws.send(JSON.stringify(createEnvelope("event", "pong", {}))))
		}
	}

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		void this.ctx.blockConcurrencyWhile(async () => {
			const stored = await this.ctx.storage.get<Record<string, RegistryEntry>>("rooms")
			if (stored) this.rooms = new Map(Object.entries(stored))
		})
	}

	private buildPublicRoomList(): PublicRoom[] {
		return [...this.rooms.values()]
			.filter(entry => LobbyRegistryDO.shouldIncludeRegisteredPublicRoom(entry))
			.map(r => ({
				roomId: r.roomId,
				name: r.name,
				hostName: r.hostName,
				playerCount: r.playerCount,
				maxPlayers: r.maxPlayers,
				settings: r.settings,
			}))
	}

	/** Whether a stored registry row should appear in lobby listings. */
	static shouldIncludeRegisteredPublicRoom(entry: {
		playerCount: number
		maxPlayers: number
	}): boolean {
		return entry.playerCount > 0 && entry.playerCount < entry.maxPlayers
	}

	private sendPublicRooms(ws: WebSocket) {
		const list = this.buildPublicRoomList()
		Result.try(() => ws.send(JSON.stringify(createEnvelope("event", "public_rooms", list))))
	}

	private broadcastPublicRooms() {
		const list = this.buildPublicRoomList()
		const message = JSON.stringify(createEnvelope("event", "public_rooms", list))
		for (const ws of this.ctx.getWebSockets()) {
			Result.try(() => ws.send(message))
		}
	}
}
