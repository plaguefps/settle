import { Effect, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { cookieValues, heldHashes } from "./seat-cookies"
import { cryptoLayer, hashSecret } from "./secrets"

const secret = (digit: string) => Str.repeat(64)(digit)

describe("seat cookies", () => {
	it("reads every value of a repeated cookie name, in header order", () => {
		const name = "settle-seat"
		expect(
			cookieValues({
				header: `other=1; settle-seat=${secret("a")}; settle-seat=${secret("b")}`,
				name,
			}),
		).toEqual([secret("a"), secret("b")])
		expect(cookieValues({ header: "settle-seat=a=b", name })).toEqual(["a=b"])
		expect(cookieValues({ header: "", name })).toEqual([])
	})

	it("hashes every well-formed seat secret and skips the rest", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const held = yield* heldHashes({
					cookie: `settle-seat=not-hex; settle-seat=${secret("a")}; x=1; settle-seat=${secret("b")}`,
				})

				const expected = yield* Effect.forEach([secret("a"), secret("b")], hashSecret, {
					concurrency: 1,
				})

				const none = yield* heldHashes({})

				expect(held).toEqual(expected)
				expect(none).toEqual([])
			}).pipe(Effect.provide(cryptoLayer)),
		))
})
