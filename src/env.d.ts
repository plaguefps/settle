/// <reference types="vite/client" />
/// <reference types="@cloudflare/workers-types" />

interface ImportMetaEnv {
	readonly BETTER_AUTH_URL: string
}

declare namespace Cloudflare {
	interface Env {
		USER_SESSION: DurableObjectNamespace<
			import("@/backend/durable-objects/user-session").UserSession
		>
		GAME_ROOM: DurableObjectNamespace<import("@/backend/durable-objects/game-room").GameRoom>
		LOBBY_REGISTRY: DurableObjectNamespace<
			import("@/backend/durable-objects/lobby-registry").LobbyRegistry
		>
		BETTER_AUTH_URL: string
		BETTER_AUTH_ALLOWED_HOSTS: string
		BETTER_AUTH_SECRET: string
		GOOGLE_CLIENT_ID: string
		GOOGLE_CLIENT_SECRET: string
		DISCORD_CLIENT_ID: string
		DISCORD_CLIENT_SECRET: string
		TURSO_DATABASE_URL: string
		TURSO_DATABASE_TOKEN: string
	}
}

interface Env extends Cloudflare.Env {}

interface ImportMeta {
	readonly env: ImportMetaEnv
}
