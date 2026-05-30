import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { createDb, type Database } from "@/db"
import * as schema from "@/db/schema"

/** Create auth. */
export function createAuth(db: Database) {
	return betterAuth({
		database: drizzleAdapter(db, { provider: "sqlite", schema }),
		emailAndPassword: { enabled: true },
		plugins: [tanstackStartCookies()],
	})
}

/** Returns auth from env. */
export async function getAuthFromEnv() {
	const { getCfEnv } = await import("@/cf-env")
	return createAuth(createDb(getCfEnv().DB))
}
