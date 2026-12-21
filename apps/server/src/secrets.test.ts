// oxlint-disable effecttsgo/unstable-api-usage -- the tests drive effect/crypto services directly.
import { Array, Effect, String as Str } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { describe, expect, it } from "vite-plus/test"
import {
	cryptoLayer,
	hashSecret,
	randomRoomCode,
	randomSecret,
	type RequestHeaders,
	requestOrigin,
	uniformBelow,
} from "./secrets"

const test =
	(effect: Effect.Effect<void, never, SecureRandom.SecureRandom | Digest.Digest>) => () =>
		Effect.runPromise(effect.pipe(Effect.provide(cryptoLayer)))

/** A SecureRandom that returns the given draws in order, one per `randomBytes` call. */
const scripted = (draws: ReadonlyArray<ReadonlyArray<number>>) => {
	let index = 0

	return SecureRandom.make(size => {
		// Each scripted draw names exactly the bytes the code under test asks for.
		const draw = Uint8Array.from(draws[index++] ?? [])

		if (draw.length !== size) throw new Error(`Expected a ${size}-byte draw`)

		return draw
	})
}

const filled = (byte: number) => SecureRandom.make(size => new Uint8Array(size).fill(byte))

const withRandom =
	(random: SecureRandom.SecureRandom["Service"]) =>
	<A>(effect: Effect.Effect<A, never, SecureRandom.SecureRandom>) =>
		Effect.runSync(effect.pipe(Effect.provideService(SecureRandom.SecureRandom, random)))

/** The implementation this module replaced: Web Crypto SHA-256 and hand-rolled lowercase hex. */
const legacyHash = (secret: string) =>
	Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))).pipe(
		Effect.map(digest =>
			Array.join(
				Array.map(Array.fromIterable(new Uint8Array(digest)), byte =>
					Str.padStart(2, "0")(byte.toString(16)),
				),
				"",
			),
		),
	)

describe("seat secret hash", () => {
	it(
		"matches the SHA-256 test vectors as 64 lowercase hex characters",
		test(
			Effect.gen(function* () {
				const abc = yield* hashSecret("abc")
				const empty = yield* hashSecret("")
				expect(abc).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
				expect(empty).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
			}),
		),
	)

	it(
		"is byte-identical to the stored format the room already uses",
		test(
			Effect.gen(function* () {
				for (let count = 0; count < 32; count++) {
					const secret = yield* randomSecret
					const hash = yield* hashSecret(secret)
					expect(hash).toMatch(/^[0-9a-f]{64}$/)
					const legacy = yield* legacyHash(secret)
					expect(hash).toBe(legacy)
				}
			}),
		),
	)
})

describe("room code and seat secret", () => {
	it("encodes 256 random bits as lowercase hex", () => {
		expect(withRandom(filled(0xab))(randomSecret)).toBe(Str.repeat(32)("ab"))
		expect(withRandom(filled(0x0f))(randomSecret)).toBe(Str.repeat(32)("0f"))
	})

	it("encodes 128 random bits as 26 base32 characters", () => {
		expect(withRandom(filled(0x00))(randomRoomCode)).toBe(Str.repeat(26)("a"))
		// The first character carries the top three bits, every other one five bits.
		expect(withRandom(filled(0xff))(randomRoomCode)).toBe(`h${Str.repeat(25)("7")}`)
	})

	it(
		"draws both from Web Crypto in the expected shape",
		test(
			Effect.gen(function* () {
				const secret = yield* randomSecret
				const code = yield* randomRoomCode
				expect(secret).toMatch(/^[0-9a-f]{64}$/)
				expect(code).toMatch(/^[a-z2-7]{26}$/)
			}),
		),
	)
})

describe("uniform draw", () => {
	const below = (bound: number, draws: ReadonlyArray<ReadonlyArray<number>>) =>
		withRandom(scripted(draws))(uniformBelow(bound))

	it("rejects the top 2^32 mod bound values and retries", () => {
		// 2^32 mod 3 = 1, so only 0xffffffff is rejected for bound 3.
		expect(
			below(3, [
				[0xff, 0xff, 0xff, 0xff],
				[0x00, 0x00, 0x00, 0x05],
			]),
		).toBe(2)
		expect(below(3, [[0xff, 0xff, 0xff, 0xfe]])).toBe(0xfffffffe % 3)
		// 2^32 mod 6 = 4, so the top four values are rejected.
		expect(
			below(6, [
				[0xff, 0xff, 0xff, 0xfc],
				[0xff, 0xff, 0xff, 0xfb],
			]),
		).toBe(0xfffffffb % 6)
	})

	it("accepts every value when the bound is 2^32", () => {
		expect(below(2 ** 32, [[0xff, 0xff, 0xff, 0xff]])).toBe(0xffffffff)
	})

	it("draws synchronously from Web Crypto and stays within the bound", () => {
		// runSync throws on an async boundary, so this also proves the draw is synchronous.
		const draws = Effect.runSync(
			Effect.forEach(Array.range(1, 400), () => uniformBelow(6), { concurrency: 1 }).pipe(
				Effect.provide(SecureRandom.layerWebCrypto),
			),
		)

		expect(Array.every(draws, value => Number.isInteger(value) && value >= 0 && value < 6)).toBe(
			true,
		)
		expect(new Set(draws).size).toBe(6)
	})
})

type OriginCase = {
	readonly row: string
	readonly headers: RequestHeaders
	readonly expected: boolean
}

describe("same-origin check", () => {
	const host = "localhost:5199"

	const rows: ReadonlyArray<OriginCase> = [
		{ row: "same http origin", headers: { origin: "http://localhost:5199", host }, expected: true },
		{
			row: "same https origin",
			headers: { origin: "https://localhost:5199", host },
			expected: true,
		},
		{ row: "missing Origin", headers: { host }, expected: false },
		{ row: "empty Origin", headers: { origin: "", host }, expected: false },
		{ row: "missing Host", headers: { origin: "http://localhost:5199" }, expected: false },
		{ row: "empty Host", headers: { origin: "http://localhost:5199", host: "" }, expected: false },
		{ row: "unparseable Origin", headers: { origin: "not a url", host }, expected: false },
		{ row: "opaque null Origin", headers: { origin: "null", host }, expected: false },
		{ row: "ftp protocol", headers: { origin: "ftp://localhost:5199", host }, expected: false },
		{ row: "file protocol", headers: { origin: "file:///localhost:5199", host }, expected: false },
		{ row: "other port", headers: { origin: "http://localhost:5200", host }, expected: false },
		{ row: "cross-site", headers: { origin: "https://evil.example", host }, expected: false },
		{
			row: "lookalike host",
			headers: { origin: "http://localhost:5199.evil.example", host },
			expected: false,
		},
	]

	it("accepts only an http(s) Origin whose host is the request Host", () => {
		for (const { row, headers, expected } of rows)
			expect(requestOrigin(headers), row).toBe(expected)
	})
})
