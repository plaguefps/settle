import { env, type Env } from "cloudflare:workers"

export type CfEnv = Env & {
	BETTER_AUTH_SECRET: string
	BETTER_AUTH_URL: string
}

export function getCfEnv(): CfEnv {
	return env as CfEnv
}
