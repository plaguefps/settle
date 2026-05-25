/// <reference types="@cloudflare/workers-types" />

import type { GameRoom } from "@/server/durable-objects/game-room"
import type { LobbyRegistry } from "@/server/durable-objects/lobby-registry"
import type { UserSession } from "@/server/durable-objects/user-session"

declare module "cloudflare:workers" {
	interface Env {
		DB: D1Database
		USER_SESSION: DurableObjectNamespace<UserSession>
		GAME_ROOM: DurableObjectNamespace<GameRoom>
		LOBBY_REGISTRY: DurableObjectNamespace<LobbyRegistry>
		BETTER_AUTH_SECRET: string
		BETTER_AUTH_URL: string
	}
}

export {}
