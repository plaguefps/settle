import type { PublicRoom } from "@/shared/game/protocol"
import type { RegisterRoomBody, UnregisterRoomBody } from "@/shared/game/protocol"
import type { LobbyRegistryState } from "@/shared/game/protocol/agent-state"
import { Agent } from "agents"
import { eq } from "drizzle-orm"
import { drizzle, type DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite"
import { migrate } from "drizzle-orm/durable-sqlite/migrator"
import migrations from "@/backend/db/drizzle/lobby-registry/migrations"
import {
	lobbyRegistrySchema,
	registryRoom,
	type LobbyRegistrySchema,
} from "@/backend/db/lobby-registry/schema"
import { registryRowsToPublicRooms } from "@/backend/durable-objects/public-room-list"

/** Global lobby listing backed by SQLite; state syncs to all connected clients. */
export class LobbyRegistry extends Agent<Env, LobbyRegistryState> {
	override initialState: LobbyRegistryState = { rooms: [] }

	private readonly db: DrizzleSqliteDODatabase<LobbyRegistrySchema>

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		this.db = drizzle(ctx.storage, { schema: lobbyRegistrySchema })
	}

	override async onStart() {
		await this.migrateLobbyRegistry()
		this.setState({ rooms: this.buildPublicRoomList() })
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
		this.setState({ rooms: this.buildPublicRoomList() })
	}

	unregister(body: UnregisterRoomBody): void {
		this.db.delete(registryRoom).where(eq(registryRoom.roomId, body.roomId)).run()
		this.setState({ rooms: this.buildPublicRoomList() })
	}

	/** Server Method: Returns the current joinable public room list (HTTP bootstrap). */
	listRooms(): PublicRoom[] {
		return this.buildPublicRoomList()
	}

	private buildPublicRoomList(): PublicRoom[] {
		return registryRowsToPublicRooms(this.db.select().from(registryRoom).all())
	}
}
