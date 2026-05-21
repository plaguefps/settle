/// <reference types="@cloudflare/workers-types" />

declare module "cloudflare:workers" {
	interface Env {
		DB: D1Database
		USER_SESSION: DurableObjectNamespace
		GAME_ROOM: DurableObjectNamespace
		LOBBY_REGISTRY: DurableObjectNamespace
		BETTER_AUTH_SECRET: string
		BETTER_AUTH_URL: string
	}
}

export {}
