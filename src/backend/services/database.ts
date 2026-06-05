import { drizzle } from "drizzle-orm/d1"
import { Context, Effect, Layer } from "effect"
import { schema } from "@/backend/db/schema"

/** Drizzle client backed by Cloudflare D1. */
export class Database extends Context.Service<Database>()("settle/Database", {
	make: Effect.gen(function* () {
		const { getCfEnv } = yield* Effect.promise(() => import("@/backend/cf-env"))
		return drizzle(getCfEnv().DB, { schema })
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
