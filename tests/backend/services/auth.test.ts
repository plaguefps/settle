import { afterAll, describe, expect, mock, test } from "bun:test"
import { Context, Layer, ManagedRuntime } from "effect"
import { Database } from "@/backend/services/database"
import { SOCIAL_AUTH_PROVIDERS } from "@/shared/auth/social-providers"

const mockDb = {} as Context.Service.Shape<typeof Database>

void mock.module("cloudflare:workers", () => ({
	env: {
		BETTER_AUTH_SECRET: "test-secret",
		BETTER_AUTH_URL: "http://localhost:3000",
		BETTER_AUTH_ALLOWED_HOSTS: "",
		GOOGLE_CLIENT_ID: "test-google-client-id",
		GOOGLE_CLIENT_SECRET: "test-google-client-secret",
		DISCORD_CLIENT_ID: "test-discord-client-id",
		DISCORD_CLIENT_SECRET: "test-discord-client-secret",
		DB: mockDb,
	},
}))

const { Auth } = await import("@/backend/services/auth")

const testLayer = Auth.layer.pipe(Layer.provide(Layer.succeed(Database)(mockDb)))

const testRuntime = ManagedRuntime.make(testLayer)

afterAll(async () => {
	await testRuntime.dispose()
})

describe("Auth service", () => {
	test("provides api and handler via ManagedRuntime", async () => {
		const auth = await testRuntime.runPromise(Auth)
		expect(auth.api).toBeDefined()
		expect(typeof auth.handler).toBe("function")
	})

	test("configures social-only sign-in without email and password", async () => {
		const auth = await testRuntime.runPromise(Auth)
		const { options } = auth

		expect("emailAndPassword" in options).toBe(false)
		expect(Object.keys(options.socialProviders)).toEqual([...SOCIAL_AUTH_PROVIDERS])
		expect(options.baseURL).toEqual({
			allowedHosts: ["localhost:3000", "localhost"],
			protocol: "http",
			fallback: "http://localhost:3000",
		})
		expect(options.advanced?.useSecureCookies).toBe(false)
		expect(options.advanced?.defaultCookieAttributes).toEqual({
			sameSite: "lax",
			secure: false,
			httpOnly: true,
		})
	})
})
