import type { RoomSettings } from "@/shared/game/protocol/state/settings"
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"

/** One advertised public lobby room in the global registry DO. */
export const registryRoom = sqliteTable("registry_room", {
	roomId: text("room_id").primaryKey(),
	name: text("name").notNull(),
	hostName: text("host_name").notNull(),
	playerCount: integer("player_count").notNull(),
	maxPlayers: integer("max_players").notNull(),
	settings: text("settings", { mode: "json" }).$type<RoomSettings>().notNull(),
	updatedAt: integer("updated_at").notNull(),
})

export const lobbyRegistrySchema = {
	registryRoom,
}

export type LobbyRegistrySchema = typeof lobbyRegistrySchema
