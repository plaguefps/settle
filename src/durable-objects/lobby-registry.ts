import { DurableObject } from "cloudflare:workers"
import type { PublicRoom, RoomSettings } from "@/game/protocol/messages"

type Env = {
	LOBBY_REGISTRY: DurableObjectNamespace
}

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

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url)

		if (url.pathname === "/register" && request.method === "POST") {
			const body = (await request.json()) as RegistryEntry
			this.rooms.set(body.roomId, { ...body, updatedAt: Date.now() })
			await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
			return Response.json({ ok: true })
		}

		if (url.pathname === "/unregister" && request.method === "POST") {
			const { roomId } = (await request.json()) as { roomId: string }
			this.rooms.delete(roomId)
			await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
			return Response.json({ ok: true })
		}

		if (url.pathname === "/list") {
			const list: PublicRoom[] = [...this.rooms.values()]
				.filter((r) => r.playerCount < r.maxPlayers)
				.map((r) => ({
					roomId: r.roomId,
					name: r.name,
					hostName: r.hostName,
					playerCount: r.playerCount,
					maxPlayers: r.maxPlayers,
					settings: r.settings,
				}))
			return Response.json(list)
		}

		return new Response("Not found", { status: 404 })
	}

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		this.ctx.blockConcurrencyWhile(async () => {
			const stored = await this.ctx.storage.get<Record<string, RegistryEntry>>("rooms")
			if (stored) this.rooms = new Map(Object.entries(stored))
		})
	}
}
