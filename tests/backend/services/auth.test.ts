import { afterAll, describe, expect, test } from "bun:test"
import { Context, Layer, ManagedRuntime } from "effect"
import { Auth } from "@/backend/services/auth"
import { Database } from "@/backend/services/database"

const mockDb = {} as Context.Service.Shape<typeof Database>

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
})
