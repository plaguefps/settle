import type { RuntimeContext } from "alchemy/RuntimeContext"
import { describe, expect } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { createClient } from "@libsql/client"
import { drizzle } from "drizzle-orm/libsql"
import { Effect } from "effect"
import { makeSettleAuth } from "@/backend/services/auth"
import { authRuntimeContext } from "@/backend/services/layers"
import { it } from "../../alchemy-test"

type SettleAuth = Effect.Success<ReturnType<typeof makeSettleAuth>>

const migrationsDir = join(import.meta.dir, "../../../src/backend/db/drizzle")

const applyAuthMigrations = (execute: (statement: string) => Promise<void>) => {
	const folders = readdirSync(migrationsDir)
		.filter(name => name !== "meta")
		.sort()
	return Effect.gen(function* () {
		for (const folder of folders) {
			const sql = readFileSync(join(migrationsDir, folder, "migration.sql"), "utf8")
			for (const statement of sql.split("--> statement-breakpoint")) {
				const trimmed = statement.trim()
				if (trimmed.length > 0) yield* Effect.promise(() => execute(trimmed))
			}
		}
	})
}

const testEnv = {
	BETTER_AUTH_SECRET: "test-secret",
	BETTER_AUTH_URL: "http://localhost:3000",
	BETTER_AUTH_ALLOWED_HOSTS: "localhost:3000",
	GOOGLE_CLIENT_ID: "test-google-client",
	GOOGLE_CLIENT_SECRET: "test-google-secret",
	DISCORD_CLIENT_ID: "test-discord-client",
	DISCORD_CLIENT_SECRET: "test-discord-secret",
	TURSO_DATABASE_URL: "file::memory:",
	TURSO_DATABASE_TOKEN: "test-token",
	GAME_ROOM: {} as Env["GAME_ROOM"],
	USER_SESSION: {} as Env["USER_SESSION"],
	LOBBY_REGISTRY: {} as Env["LOBBY_REGISTRY"],
} satisfies Env

const withAuth = <A, E>(use: (auth: SettleAuth) => Effect.Effect<A, E, RuntimeContext>) => {
	const client = createClient({ url: ":memory:" })
	const db = drizzle({ client })
	return applyAuthMigrations(statement => client.execute(statement).then(() => undefined)).pipe(
		Effect.andThen(
			Effect.gen(function* () {
				const auth = yield* makeSettleAuth(testEnv, db)
				return yield* use(auth)
			}),
		),
		Effect.provide(authRuntimeContext),
		Effect.scoped,
		Effect.runPromise,
	)
}

const authRequest = (auth: SettleAuth, request: Request) =>
	Effect.gen(function* () {
		const instance = yield* auth.auth
		const response = yield* Effect.tryPromise(() => instance.handler(request))
		const json: unknown = yield* Effect.tryPromise(() => response.json())
		return { status: response.status, json }
	})

describe("Alchemy Better Auth", () => {
	it("returns no session when the request has no cookie", async () => {
		const body = await withAuth(auth =>
			authRequest(
				auth,
				new Request("http://localhost:3000/api/auth/get-session", {
					headers: { origin: "http://localhost:3000" },
				}),
			),
		)

		expect(body).toEqual({ status: 200, json: null })
	})

	it("starts Google sign-in with the configured client id", async () => {
		const body = await withAuth(auth =>
			authRequest(
				auth,
				new Request("http://localhost:3000/api/auth/sign-in/social", {
					method: "POST",
					headers: {
						origin: "http://localhost:3000",
						"content-type": "application/json",
					},
					body: JSON.stringify({
						provider: "google",
						callbackURL: "http://localhost:3000/lobby",
					}),
				}),
			),
		)
		const url = new URL((body.json as { url: string }).url)

		expect({
			status: body.status,
			host: url.host,
			clientId: url.searchParams.get("client_id"),
		}).toEqual({
			status: 200,
			host: "accounts.google.com",
			clientId: "test-google-client",
		})
	})

	it("starts Discord sign-in with the configured client id", async () => {
		const body = await withAuth(auth =>
			authRequest(
				auth,
				new Request("http://localhost:3000/api/auth/sign-in/social", {
					method: "POST",
					headers: {
						origin: "http://localhost:3000",
						"content-type": "application/json",
					},
					body: JSON.stringify({
						provider: "discord",
						callbackURL: "http://localhost:3000/lobby",
					}),
				}),
			),
		)
		const url = new URL((body.json as { url: string }).url)

		expect({
			status: body.status,
			host: url.host,
			clientId: url.searchParams.get("client_id"),
		}).toEqual({
			status: 200,
			host: "discord.com",
			clientId: "test-discord-client",
		})
	})
})
