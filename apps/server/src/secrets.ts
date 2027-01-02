// oxlint-disable effecttsgo/unstable-api-usage -- effect/crypto, effect/encoding, and effect/http/Url are unstable modules in effect 4.2.3; the operator chose them over hand-rolled Web Crypto and URL parsing.
import { Array, Effect, Layer, Option, Result } from "effect"
import { Digest, SecureRandom } from "effect/crypto"
import { Hex } from "effect/encoding"
import * as Url from "effect/http/Url"

/** The services room code, seat secret, hash, and server dice draw from. */
export type Crypto = SecureRandom.SecureRandom | Digest.Digest

/** A case-normalized HTTP header record as supplied by `HttpServerRequest`. */
export type RequestHeaders = { readonly [name: string]: string }

/** Web Crypto backed services, provided once at each worker's composition root. */
export const cryptoLayer: Layer.Layer<Crypto> = Layer.mergeAll(
	SecureRandom.layerWebCrypto,
	Digest.layerWebCrypto,
)

const randomBytes = (size: number) =>
	SecureRandom.SecureRandom.pipe(
		Effect.service,
		Effect.flatMap(random => random.randomBytes(size)),
	)

const base32Alphabet = Array.fromIterable("abcdefghijklmnopqrstuvwxyz234567")

/** 128 random bits as 26 lowercase base32 characters. */
export const randomRoomCode = Effect.map(randomBytes(16), bytes => {
	let bits = 0n

	for (const byte of bytes) bits = (bits << 8n) | BigInt(byte)

	return Array.join(
		Array.makeBy(26, index =>
			// The five-bit index always falls within the 32-letter alphabet.
			Option.getOrThrow(Array.get(base32Alphabet, Number((bits >> BigInt(125 - 5 * index)) & 31n))),
		),
		"",
	)
})

/** 256 random bits as 64 lowercase hex characters. */
export const randomSecret = Effect.map(randomBytes(32), Hex.encode)

/** Lowercase hex SHA-256 of the secret's UTF-8 bytes. This is the only form a room stores. */
export const hashSecret = (secret: string) =>
	Digest.Digest.pipe(
		Effect.service,
		Effect.flatMap(digest => digest.digestHex(Digest.sha256, new TextEncoder().encode(secret))),
	)

const range = 2 ** 32

/**
 * An integer in `[0, bound)` for `0 < bound <= 2^32`. Draws a big-endian
 * 32-bit value and rejects the top `2^32 mod bound` values, so every result
 * is equally likely. `SecureRandom.randomBytes` from `layerWebCrypto` is a
 * synchronous `Effect.sync` over `crypto.getRandomValues`, so a draw never
 * introduces an async boundary.
 */
export const uniformBelow = (bound: number) =>
	Effect.gen(function* () {
		const limit = range - (range % bound)

		for (;;) {
			const bytes = yield* randomBytes(4)
			const value = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0)

			if (value < limit) return value % bound
		}
	})

/**
 * True when `origin` is an http(s) origin whose host is `host`. Both come
 * from request headers; an absent header is the empty string.
 */
const sameOrigin = (origin: string, host: string) =>
	host !== "" &&
	Result.match(Url.fromString(origin), {
		onFailure: () => false,
		onSuccess: parsed =>
			(parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host === host,
	})

/** Reads `Origin` and `Host` from a header record and checks them with {@link sameOrigin}. */
export const requestOrigin = (headers: RequestHeaders) =>
	sameOrigin(
		Option.getOrElse(Option.fromNullishOr(headers.origin), () => ""),
		Option.getOrElse(Option.fromNullishOr(headers.host), () => ""),
	)
