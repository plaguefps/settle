import { createClient } from "@libsql/client/web"
import { drizzle } from "drizzle-orm/libsql/web"
import { Context, Effect, Layer } from "effect"

/**
 * Promise Drizzle client backed by Turso/libSQL.
 * Better Auth's adapter requires the Promise query API (not Effect Drizzle).
 */
export class Database extends Context.Service<Database>()("settle/Database", {
	make: Effect.gen(function* () {
		const { env } = yield* Effect.promise(() => import("cloudflare:workers"))
		const client = createClient({
			url: env.TURSO_DATABASE_URL,
			authToken: env.TURSO_DATABASE_TOKEN,
		})
		return drizzle({ client })
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
