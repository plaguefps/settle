import { createClient, type Client, type Config } from "@libsql/client/web"
import { drizzle } from "drizzle-orm/libsql/web"
import { Context, Effect, Layer } from "effect"

/**
 * Promise Drizzle client for Turso/libSQL.
 *
 * Alchemy's Drizzle guide opens `Drizzle.Postgres` through Hyperdrive, or
 * D1 for Cloudflare SQLite. Both are the wrong database: local Settle is
 * SQLite, production is Turso, and Better Auth's adapter needs this Promise
 * client rather than the Effect query proxy. The guide's lifetime rule
 * still applies: the client is acquired on the current scope and closed
 * when that scope ends, which is the auth request scope.
 */
export const openLibsqlDatabase = (
	url: string,
	authToken: string,
	create: (config: Config) => Client = createClient,
) =>
	Effect.acquireRelease(
		Effect.sync(() => create({ url, authToken })),
		client => Effect.sync(() => client.close()),
	).pipe(Effect.map(client => drizzle({ client })))

/** Opens the auth database from the Worker env bindings. */
export class Database extends Context.Service<Database>()("settle/Database", {
	make: Effect.gen(function* () {
		const { env } = yield* Effect.promise(() => import("cloudflare:workers"))
		return yield* openLibsqlDatabase(env.TURSO_DATABASE_URL, env.TURSO_DATABASE_TOKEN)
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
