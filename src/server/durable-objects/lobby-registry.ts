import type { PublicRoom, RegisterRoomBody } from "@/game/protocol/messages"
import type { Env } from "cloudflare:workers"
import { Agent } from "agents"

type RegistryEntry = RegisterRoomBody & { updatedAt: number }

export class LobbyRegistry extends Agent<Env> {
	private rooms = new Map<string, RegistryEntry>()

	async onStart(): Promise<void> {
		const stored = await this.ctx.storage.get<Record<string, RegistryEntry>>("rooms")
		if (stored) this.rooms = new Map(Object.entries(stored))
	}

	async registerRoom(body: RegisterRoomBody): Promise<void> {
		this.rooms.set(body.roomId, { ...body, updatedAt: Date.now() })
		await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
	}

	async unregisterRoom(roomId: string): Promise<void> {
		this.rooms.delete(roomId)
		await this.ctx.storage.put("rooms", Object.fromEntries(this.rooms))
	}

	listPublicRooms(): PublicRoom[] {
		return [...this.rooms.values()]
			.filter(r => r.playerCount < r.maxPlayers)
			.map(({ roomId, name, hostName, playerCount, maxPlayers, settings }) => ({
				roomId,
				name,
				hostName,
				playerCount,
				maxPlayers,
				settings,
			}))
	}
}
