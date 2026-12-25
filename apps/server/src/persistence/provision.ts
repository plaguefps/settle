import * as Turso from "@alchemy.run/turso"
import { AlchemyContext } from "alchemy/AlchemyContext"
import * as Command from "alchemy/Command"
import * as Output from "alchemy/Output"
import { Effect, Redacted } from "effect"

/** The free plan's one group. Every database of the organization is in it. */
const group = "default"

/** How the worker and the deploy's migration reach the database, once it exists. */
export interface Provisioned {
	readonly url: Output.Output<string, never>
	readonly token: Output.Output<Redacted.Redacted<string>, never>
}

/** Under `vpr dev`, a server over a SQLite file in this checkout. */
const localDatabase = Effect.gen(function* () {
	const server = yield* Command.Dev("AccountsServer", {
		command: `node ${import.meta.dirname}/../../../../tools/database/serve.mjs`,
		waitForUrl: true,
	})

	return {
		url: Output.map(server.url, url => url ?? ""),
		// The local server asks for no token.
		token: Output.literal(Redacted.make("")),
	} satisfies Provisioned
})

/** A Turso database, and a token for this worker alone. */
const tursoDatabase = Effect.gen(function* () {
	const database = yield* Turso.Database("Accounts", { group })
	const token = yield* Turso.DatabaseToken("AccountsToken", { database: database.name })

	return { url: database.httpUrl, token: token.token } satisfies Provisioned
})

/**
 * Declares the accounts database. This runs only where the stack does, never in the worker:
 * `accounts-database.ts` imports it behind a check that the worker's bundle drops.
 */
export const provision = Effect.gen(function* () {
	const { dev } = yield* AlchemyContext

	const provisioned: Provisioned = dev ? yield* localDatabase : yield* tursoDatabase

	return provisioned
})
