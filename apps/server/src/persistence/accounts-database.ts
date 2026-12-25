import type { Provisioned } from "./provision"
import { Database, type DatabaseService } from "@alchemy.run/better-auth"
import { createClient } from "@libsql/client/web"
import { RuntimeContext } from "alchemy"
import { Effect, Layer, Option, Redacted } from "effect"
import { libsqlDialect } from "./libsql-dialect"

/** The names that the deploy writes the address and token under in the environment. */
const urlKey = "ACCOUNTS_DATABASE_URL"

const tokenKey = "ACCOUNTS_DATABASE_TOKEN"

/** The environment of whichever hosts this: the worker, or the deploy's migration. Each has one. */
const environment = Effect.serviceOption(RuntimeContext).pipe(Effect.map(Option.getOrThrow))

/** A client for one event's queries, closed when the event ends. It speaks HTTP and holds no socket. */
const connect = Effect.map(environment, env =>
	Effect.gen(function* () {
		const url = yield* env.get<string>(urlKey)
		const token = yield* env.get<Redacted.Redacted<string>>(tokenKey)

		const client = yield* Effect.acquireRelease(
			Effect.sync(() =>
				createClient({
					url: Option.fromUndefinedOr(url).pipe(Option.getOrThrow),
					authToken: Option.fromUndefinedOr(token).pipe(Option.getOrThrow, Redacted.value),
				}),
			),
			client => Effect.sync(() => client.close()),
		)

		return { dialect: libsqlDialect(client), type: "sqlite" as const }
	}),
)

/** Binds the database into the host's environment, where `connect` reads it once it exists. */
const bind = ({ url, token }: Provisioned) =>
	Effect.gen(function* () {
		const env = yield* environment

		yield* env.set(urlKey, url)
		yield* env.set(tokenKey, token)
	})

/** The accounts database for Better Auth: Turso once deployed, a local SQLite file under `vpr dev`. */
export const accountsDatabase = Layer.effect(
	Database,
	Effect.gen(function* () {
		const service: DatabaseService = { provider: "sqlite", runtime: yield* connect }

		// The worker's bundle drops the rest, and `provision.ts` with it.
		if (globalThis.__ALCHEMY_RUNTIME__ === true) return service

		const { provision } = yield* Effect.promise(() => import("./provision"))
		const provisioned = yield* provision

		yield* bind(provisioned)

		return {
			...service,
			migrate: {
				// Under `vpr dev` each start has a new address, so a file that was deleted is migrated again.
				identity: { url: provisioned.url },
				connect: Effect.andThen(bind(provisioned), connect),
			},
		}
	}),
)
