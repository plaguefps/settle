import { env, type Env } from "cloudflare:workers"

/** Cloudflare Worker bindings plus Better Auth secrets. */
export type CfEnv = Env & {
	BETTER_AUTH_SECRET: string
	BETTER_AUTH_URL: string
}

/** Returns the runtime Worker environment (bindings and secrets). */
export function getCfEnv(): CfEnv {
	return env as CfEnv
}
