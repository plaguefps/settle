import type * as Scope from "effect/Scope"
import { BetterAuth } from "@alchemy.run/better-auth"
import { Drizzle } from "@alchemy.run/better-auth/Drizzle"
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { Context, Effect, Layer, Redacted } from "effect"
import { schema } from "@/backend/db/schema"
import { Database } from "@/backend/services/database"
import { authDynamicBaseURL, parseAllowedHosts } from "@/shared/auth/auth-origin"
import { SOCIAL_AUTH_PROVIDERS, type AuthProvider } from "@/shared/auth/social-providers"

type AdapterDatabase = Parameters<typeof drizzleAdapter>[0]

/**
 * Alchemy's `SQLite()` layer opens a `bun:sqlite` file. Its own source says a
 * deployed Worker cannot open that file, and the SQLite guide tells Workers
 * (including `alchemy dev`) to use D1 plus `getMigrations()`. Either path
 * would replace this app's Turso database and the drizzle-kit tables in
 * `src/backend/db`. The Drizzle layer with `provider: "sqlite"` is the
 * Better Auth database that keeps those tables. `migrate: false` opts out of
 * deploy-time schema changes; drizzle-kit still owns the migrations.
 */
const socialCredentials = (env: Env) => {
	const credentials = {
		google: {
			clientId: env.GOOGLE_CLIENT_ID,
			clientSecret: env.GOOGLE_CLIENT_SECRET,
		},
		discord: {
			clientId: env.DISCORD_CLIENT_ID,
			clientSecret: env.DISCORD_CLIENT_SECRET,
		},
	} satisfies Record<AuthProvider, { clientId: string; clientSecret: string }>
	return Object.fromEntries(
		SOCIAL_AUTH_PROVIDERS.map(provider => [provider, credentials[provider]]),
	) as typeof credentials
}

const settleAuthOptions = (env: Env) => {
	const isHttps = env.BETTER_AUTH_URL.startsWith("https://")
	return {
		secret: Redacted.make(env.BETTER_AUTH_SECRET),
		baseURL: authDynamicBaseURL(
			env.BETTER_AUTH_URL,
			parseAllowedHosts(env.BETTER_AUTH_ALLOWED_HOSTS || undefined),
		),
		socialProviders: socialCredentials(env),
		advanced: {
			useSecureCookies: isHttps,
			defaultCookieAttributes: {
				sameSite: "lax" as const,
				secure: isHttps,
				httpOnly: true,
			},
		},
		plugins: [tanstackStartCookies()],
		migrate: false as const,
	}
}

const runtimeFlag = globalThis as { __ALCHEMY_RUNTIME__?: boolean }
let runtimeFlagDepth = 0
let runtimeFlagPrevious: boolean | undefined

/** The adapter's database type is an index signature; drizzle's class is not. */
const asAdapterDatabase = (db: Database["Service"]): AdapterDatabase => db as AdapterDatabase

/**
 * The Vite worker is not the Effect-worker bundle that defines
 * `__ALCHEMY_RUNTIME__`. Without that flag, `BetterAuth` imports its
 * deploy-time migrator on this request path. The flag is set only for the
 * constructor and then restored. `migrate: false` already skips that migrator.
 */
const withoutDeployMigrator = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		if (runtimeFlagDepth === 0) runtimeFlagPrevious = runtimeFlag.__ALCHEMY_RUNTIME__
		runtimeFlagDepth += 1
		runtimeFlag.__ALCHEMY_RUNTIME__ = true
		return yield* effect.pipe(
			Effect.ensuring(
				Effect.sync(() => {
					runtimeFlagDepth -= 1
					if (runtimeFlagDepth === 0) runtimeFlag.__ALCHEMY_RUNTIME__ = runtimeFlagPrevious
				}),
			),
		)
	})

/** Builds the Alchemy Better Auth instance for the existing Promise Drizzle client. */
export const makeSettleAuth = (
	env: Env,
	db: Database["Service"] | Effect.Effect<Database["Service"], never, Scope.Scope>,
) =>
	withoutDeployMigrator(
		BetterAuth(settleAuthOptions(env)).pipe(
			Effect.provide(
				Drizzle(
					Effect.isEffect(db) ? db.pipe(Effect.map(asAdapterDatabase)) : asAdapterDatabase(db),
					{
						provider: "sqlite",
						schema,
					},
				),
			),
		),
	)

/** Better Auth instance wired to Turso/libSQL via Promise Drizzle. Google and Discord only. */
export class Auth extends Context.Service<
	Auth,
	Effect.Success<ReturnType<typeof makeSettleAuth>>
>()("settle/Auth", {
	make: Effect.gen(function* () {
		const { env } = yield* Effect.promise(() => import("cloudflare:workers"))
		// Passed through, not yielded here. Better Auth builds the client
		// inside the request scope and closes it when that scope ends.
		return yield* makeSettleAuth(env, Database.make)
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
