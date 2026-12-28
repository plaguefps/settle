import { Drizzle } from "@alchemy.run/better-auth/Drizzle"
import * as Turso from "@alchemy.run/turso"
import { createClient } from "@libsql/client/web"
import { Action, AdoptPolicy, RuntimeContext, Stage } from "alchemy"
import { AlchemyContext } from "alchemy/AlchemyContext"
import * as Command from "alchemy/Command"
import * as Output from "alchemy/Output"
import { drizzle } from "drizzle-orm/libsql/web"
import { Effect, Layer, Option, Redacted } from "effect"
import { productionStage } from "../stage"
import * as schema from "./auth-schema"

/** The names that the deploy writes the address and token under in the worker's environment. */
const urlKey = "ACCOUNTS_DATABASE_URL"

const tokenKey = "ACCOUNTS_DATABASE_TOKEN"

/** A client for one event's queries, closed when the event ends. It speaks HTTP and holds no socket. */
const connect = (url: string, token: Redacted.Redacted<string>) =>
	Effect.acquireRelease(
		Effect.sync(() => createClient({ url, authToken: Redacted.value(token) })),
		client => Effect.sync(() => client.close()),
	).pipe(Effect.map(client => drizzle({ client, relations: schema.authRelations })))

/** The database, from the address and token in the worker's environment. */
const database = Effect.gen(function* () {
	const env = yield* RuntimeContext
	const url = yield* env.get<string>(urlKey)
	const token = yield* env.get<Redacted.Redacted<string>>(tokenKey)

	return yield* connect(
		Option.getOrThrow(Option.fromUndefinedOr(url)),
		Option.getOrThrow(Option.fromUndefinedOr(token)),
	)
})

/**
 * Declares the database, migrates it, and puts its address in the worker's environment: Turso once
 * deployed, a server over a local SQLite file under `vpr dev`.
 */
const provision = Effect.gen(function* () {
	// The worker's bundle drops the rest.
	if (globalThis.__ALCHEMY_RUNTIME__ === true) return

	const { dev } = yield* AlchemyContext
	const env = yield* Effect.serviceOption(RuntimeContext).pipe(Effect.map(Option.getOrThrow))
	const migrationsFolder = `${import.meta.dirname}/../../migrations`

	if (!dev) {
		const stage = yield* Stage

		const turso = yield* Turso.Database("Accounts", {
			name: `settle-${stage}`,
			// The group every Turso account starts with.
			group: "default",
			migrations: migrationsFolder,
			// Only the players' own accounts outlive their stage.
			deleteProtection: stage === productionStage,
		}).pipe(
			// Turso does not record who made a database, so one that has the stage's name is the stage's.
			AdoptPolicy.adopt(),
		)

		const { token } = yield* Turso.DatabaseToken("AccountsToken", { database: turso.name })

		yield* env.set(urlKey, turso.httpUrl)
		yield* env.set(tokenKey, token)

		return
	}

	const { freePort } = yield* Effect.promise(() => import("../../../../tools/devtools/servers.mjs"))
	const port = yield* Effect.promise(freePort)
	const address = `127.0.0.1:${port}`

	// It asks for no password, so it listens to this machine alone. `turso dev` runs the same server,
	// but opens it to the network.
	const server = yield* Command.Dev("AccountsServer", {
		command: `sqld --no-welcome --http-listen-addr ${address} --db-path .alchemy/accounts`,
		port,
	})

	const noToken = Redacted.make("")

	const migrate = Action("AccountsMigration", ({ url }: { readonly url: string }) =>
		Effect.gen(function* () {
			const { migrate } = yield* Effect.promise(() => import("drizzle-orm/libsql/migrator"))
			const db = yield* connect(url, noToken)
			yield* Effect.promise(() => migrate(db, { migrationsFolder }))

			return { url }
		}).pipe(Effect.scoped),
	)

	const migrated = yield* migrate({ url: Output.map(server.url, () => `http://${address}`) })

	yield* env.set(urlKey, migrated.url)
	yield* env.set(tokenKey, Output.literal(noToken))
})

/** The accounts database, for Better Auth. */
export const accountsDatabase = Drizzle(database, { provider: "sqlite", schema }).pipe(
	Layer.merge(Layer.effectDiscard(provision)),
)
