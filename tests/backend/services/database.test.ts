import { describe, expect } from "bun:test"
import { createClient, type Client, type Config } from "@libsql/client"
import { Effect } from "effect"
import { makeSettleAuth } from "@/backend/services/auth"
import { openLibsqlDatabase } from "@/backend/services/database"
import { authRuntimeContext } from "@/backend/services/layers"
import { it } from "../../alchemy-test"

describe("libSQL Drizzle client", () => {
	it("opens with the given url and token, returns the row, and closes", async () => {
		const opened: Array<{ url: string; authToken: string | undefined }> = []
		const create = (config: Config) => {
			opened.push({ url: config.url, authToken: config.authToken })
			return createClient(config) as Client
		}
		let client: Client | undefined
		const rows = await Effect.gen(function* () {
			const db = yield* openLibsqlDatabase(":memory:", "local-test-token", create)
			client = db.$client as Client
			const result = yield* Effect.promise(() => client!.execute("select 1 as n"))
			return result.rows.map(row => ({ n: Number(row.n) }))
		}).pipe(Effect.scoped, Effect.runPromise)

		expect(opened).toEqual([{ url: ":memory:", authToken: "local-test-token" }])
		expect(rows).toEqual([{ n: 1 }])
		const afterClose = await client!.execute("select 1").then(
			() => "open",
			(error: Error) => error.message,
		)
		expect(afterClose).toBe("CLIENT_CLOSED: The client is closed")
	})

	it("closes the client after Better Auth finishes the request", async () => {
		let client: Client | undefined
		const create = (config: Config) => {
			const opened = createClient(config) as Client
			client = opened
			return opened
		}
		const env = {
			BETTER_AUTH_SECRET: "test-secret",
			BETTER_AUTH_URL: "http://localhost:3000",
			BETTER_AUTH_ALLOWED_HOSTS: "localhost:3000",
			GOOGLE_CLIENT_ID: "test-google-client",
			GOOGLE_CLIENT_SECRET: "test-google-secret",
			DISCORD_CLIENT_ID: "test-discord-client",
			DISCORD_CLIENT_SECRET: "test-discord-secret",
			TURSO_DATABASE_URL: ":memory:",
			TURSO_DATABASE_TOKEN: "local-test-token",
			GAME_ROOM: {} as Env["GAME_ROOM"],
			USER_SESSION: {} as Env["USER_SESSION"],
			LOBBY_REGISTRY: {} as Env["LOBBY_REGISTRY"],
		} satisfies Env
		const body = await Effect.gen(function* () {
			const auth = yield* makeSettleAuth(
				env,
				openLibsqlDatabase(":memory:", "local-test-token", create),
			)
			const instance = yield* auth.auth
			const response = yield* Effect.tryPromise(() =>
				instance.handler(
					new Request("http://localhost:3000/api/auth/get-session", {
						headers: { origin: "http://localhost:3000" },
					}),
				),
			)
			const json: unknown = yield* Effect.tryPromise(() => response.json())
			return { status: response.status, json }
		}).pipe(Effect.provide(authRuntimeContext), Effect.scoped, Effect.runPromise)

		expect(body).toEqual({ status: 200, json: null })
		const afterClose = await client!.execute("select 1").then(
			() => "open",
			(error: Error) => error.message,
		)
		expect(afterClose).toBe("CLIENT_CLOSED: The client is closed")
	})
})
