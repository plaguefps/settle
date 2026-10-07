import * as Test from "alchemy/Test/Bun"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

/**
 * Alchemy's Effect Bun runner for the suite.
 *
 * `dev` and `sidecar` stay off so a unit test does not start workerd or
 * talk to Cloudflare. The suite does not call `deploy` or `destroy`: those
 * apply the stack, and the state store has been returning 429.
 */
const api = Test.make({
	providers: Layer.empty,
	dev: false,
	sidecar: false,
})

const asEffect = (fn: () => unknown) =>
	Effect.promise(async () => {
		await fn()
	})

/** Runs a test body as an Effect on Alchemy's Bun runner. */
export const it = (name: string, fn: () => unknown) => api.test(name, asEffect(fn))

/** Same runner as {@link it}. Some files already named the callback `test`. */
export const test = it

export const beforeEach = (fn: () => unknown) => api.beforeEach(asEffect(fn))

export const afterEach = (fn: () => unknown) => api.afterEach(asEffect(fn))

export const beforeAll = (fn: () => unknown) => {
	api.beforeAll(asEffect(fn))
}

export const afterAll = (fn: () => unknown) => {
	api.afterAll(asEffect(fn))
}
