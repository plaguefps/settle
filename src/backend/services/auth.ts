import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { Context, Effect, Layer } from "effect"
import * as schema from "@/backend/db/schema"
import { Database } from "@/backend/services/database"
import { authDynamicBaseURL, parseAllowedHosts } from "@/shared/auth/auth-origin"
import { SOCIAL_AUTH_PROVIDERS, type AuthProvider } from "@/shared/auth/social-providers"

const socialProviderCredentials = (
	env: Env,
): Record<AuthProvider, { clientId: string; clientSecret: string }> => ({
	google: {
		clientId: env.GOOGLE_CLIENT_ID,
		clientSecret: env.GOOGLE_CLIENT_SECRET,
	},
	discord: {
		clientId: env.DISCORD_CLIENT_ID,
		clientSecret: env.DISCORD_CLIENT_SECRET,
	},
})

/** Better Auth instance wired to D1 via Drizzle with social-only sign-in. */
export class Auth extends Context.Service<Auth>()("settle/Auth", {
	make: Effect.gen(function* () {
		const db = yield* Database
		const { env } = yield* Effect.promise(() => import("cloudflare:workers"))
		const credentials = socialProviderCredentials(env)
		const isHttps = env.BETTER_AUTH_URL.startsWith("https://")

		return betterAuth({
			secret: env.BETTER_AUTH_SECRET,
			baseURL: authDynamicBaseURL(
				env.BETTER_AUTH_URL,
				parseAllowedHosts(env.BETTER_AUTH_ALLOWED_HOSTS || undefined),
			),
			database: drizzleAdapter(db, { provider: "sqlite", schema }),
			socialProviders: Object.fromEntries(
				SOCIAL_AUTH_PROVIDERS.map(provider => [provider, credentials[provider]]),
			),
			advanced: {
				useSecureCookies: isHttps,
				defaultCookieAttributes: {
					sameSite: "lax",
					secure: isHttps,
					httpOnly: true,
				},
			},
			plugins: [tanstackStartCookies()],
		})
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
