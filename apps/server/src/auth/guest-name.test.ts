// oxlint-disable effecttsgo/unstable-api-usage -- the names draw from effect/crypto.
import { Array, Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { describe, expect, it } from "vite-plus/test"
import { cryptoLayer } from "../secrets"
import { randomGuestName } from "./guest-name"

/** Every random byte is `byte`. */
const always = (byte: number) =>
	Layer.succeed(
		SecureRandom.SecureRandom,
		SecureRandom.make(size => new Uint8Array(size).fill(byte)),
	)

describe("a guest's name", () => {
	it("is a name and four digits", () =>
		randomGuestName.pipe(
			Effect.replicateEffect(200),
			Effect.map(drawn => {
				for (const name of drawn) expect(name).toMatch(/^[A-Z][a-z]{1,5}#\d{4}$/)
				expect(Array.dedupe(drawn).length).toBeGreaterThan(150)
			}),
			Effect.provide(cryptoLayer),
			Effect.runPromise,
		))

	it("keeps the zeros its number starts with", () =>
		randomGuestName.pipe(
			Effect.map(name => expect(name).toBe("Ada#0000")),
			Effect.provide(always(0)),
			Effect.runPromise,
		))
})
