import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { Context, Effect, Layer } from "effect"
import * as schema from "@/backend/db/schema"
import { Database } from "@/backend/services/database"

const blockedCredentialPaths = new Set(["/sign-in/email", "/sign-up/email"])

/** Better Auth instance wired to D1 via Drizzle with social-only sign-in. */
export class Auth extends Context.Service<Auth>()("settle/Auth", {
	make: Effect.gen(function* () {
		const db = yield* Database
		const { env } = yield* Effect.promise(() => import("cloudflare:workers"))

		return betterAuth({
			secret: env.BETTER_AUTH_SECRET,
			baseURL: env.BETTER_AUTH_URL,
			trustedOrigins: [env.BETTER_AUTH_URL],
			database: drizzleAdapter(db, { provider: "sqlite", schema }),
			socialProviders: {
				google: {
					clientId: env.GOOGLE_CLIENT_ID,
					clientSecret: env.GOOGLE_CLIENT_SECRET,
				},
				discord: {
					clientId: env.DISCORD_CLIENT_ID,
					clientSecret: env.DISCORD_CLIENT_SECRET,
				},
			},
			hooks: {
				before: createAuthMiddleware(async ctx => {
					if (!blockedCredentialPaths.has(ctx.path)) {
						return
					}

					throw new APIError("NOT_FOUND", {
						message: "Email and password sign-in is disabled.",
					})
				}),
			},
			plugins: [tanstackStartCookies()],
		})
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
