import { Array, Effect, Option, String as Str } from "effect"

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length))

const hex = (bytes: Uint8Array) =>
	Array.join(
		Array.map(Array.fromIterable(bytes), byte => Str.padStart(2, "0")(byte.toString(16))),
		"",
	)

const base32Alphabet = Array.fromIterable("abcdefghijklmnopqrstuvwxyz234567")

/** 128 random bits as 26 lowercase base32 characters. */
export const randomRoomCode = Effect.sync(() => {
	const bytes = randomBytes(16)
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
export const randomSecret = Effect.sync(() => hex(randomBytes(32)))

export const hashSecret = (secret: string) =>
	Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))).pipe(
		Effect.map(digest => hex(new Uint8Array(digest))),
	)

/** An integer in `[0, bound)` from `crypto.getRandomValues`, by rejection sampling. */
export const uniformBelow = (bound: number) => {
	const range = 2 ** 32
	const limit = range - (range % bound)

	for (;;) {
		const [value = range] = crypto.getRandomValues(new Uint32Array(1))

		if (value < limit) return value % bound
	}
}

/**
 * True when `origin` is an http(s) origin whose host is `host`. Both come
 * from request headers; an absent header is the empty string.
 */
const sameOrigin = (origin: string, host: string) => {
	if (host === "" || !URL.canParse(origin)) return false
	const parsed = new URL(origin)

	return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host === host
}

/** Reads `Origin` and `Host` from a header record and checks them with {@link sameOrigin}. */
export const requestOrigin = (headers: { readonly [name: string]: string }) =>
	sameOrigin(
		Option.getOrElse(Option.fromNullishOr(headers.origin), () => ""),
		Option.getOrElse(Option.fromNullishOr(headers.host), () => ""),
	)
