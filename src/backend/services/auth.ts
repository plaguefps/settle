import { BetterAuth } from "@alchemy.run/better-auth"
import { Drizzle } from "@alchemy.run/better-auth/Drizzle"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { Context, Effect, Layer, Redacted } from "effect"
import { schema } from "@/backend/db/schema"
import { Database } from "@/backend/services/database"
import { authDynamicBaseURL, parseAllowedHosts } from "@/shared/auth/auth-origin"
import { SOCIAL_AUTH_PROVIDERS, type AuthProvider } from "@/shared/auth/social-providers"

type AuthDrizzle = Parameters<typeof Drizzle>[0]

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

const authDrizzle = (db: Database["Service"]): AuthDrizzle => db as AuthDrizzle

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

export const makeSettleAuth = (env: Env, db: Database["Service"]) =>
	withoutDeployMigrator(
		BetterAuth(settleAuthOptions(env)).pipe(
			Effect.provide(Drizzle(authDrizzle(db), { provider: "sqlite", schema })),
		),
	)

export class Auth extends Context.Service<
	Auth,
	Effect.Success<ReturnType<typeof makeSettleAuth>>
>()("settle/Auth", {
	make: Effect.gen(function* () {
		const { env } = yield* Effect.promise(() => import("cloudflare:workers"))
		const db = yield* Database
		return yield* makeSettleAuth(env, db)
	}),
}) {
	static readonly layer = Layer.provide(Layer.effect(this, this.make), Database.layer)
}
