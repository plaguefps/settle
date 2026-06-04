/// <reference types="@cloudflare/workers-types" />

import type { GameRoomDO } from "@/backend/durable-objects/game-room"
import type { LobbyRegistryDO } from "@/backend/durable-objects/lobby-registry"
import type { UserSessionDO } from "@/backend/durable-objects/user-session"

declare module "cloudflare:workers" {
	interface Env {
		DB: D1Database
		USER_SESSION: DurableObjectNamespace<UserSessionDO>
		GAME_ROOM: DurableObjectNamespace<GameRoomDO>
		LOBBY_REGISTRY: DurableObjectNamespace<LobbyRegistryDO>
		BETTER_AUTH_SECRET: string
		BETTER_AUTH_URL: string
	}
}

export {}
