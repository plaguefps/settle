import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { Context, Effect, Layer } from "effect"
import * as schema from "@/backend/db/schema"
import { Database } from "@/backend/services/database"

/** Better Auth instance wired to D1 via Drizzle. */
export class Auth extends Context.Service<Auth>()("settle/Auth", {
	make: Effect.gen(function* () {
		const db = yield* Database
		return betterAuth({
			database: drizzleAdapter(db, { provider: "sqlite", schema }),
			emailAndPassword: { enabled: true },
			plugins: [tanstackStartCookies()],
		})
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
