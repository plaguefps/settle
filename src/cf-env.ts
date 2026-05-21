import { env } from "cloudflare:workers"

export type CfEnv = {
	DB: D1Database
	USER_SESSION: DurableObjectNamespace
	GAME_ROOM: DurableObjectNamespace
	LOBBY_REGISTRY: DurableObjectNamespace
	BETTER_AUTH_SECRET: string
	BETTER_AUTH_URL: string
}

export function getCfEnv(): CfEnv {
	return env as CfEnv
}
