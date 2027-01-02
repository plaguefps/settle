import { SeatSecret, seatCookie } from "@settle/protocol"
import { Array, Effect, Option, Result, Schema, String as Str } from "effect"
import { hashSecret, type RequestHeaders } from "./secrets"

type CookieLookup = {
	readonly header: string
	readonly name: string
}

/**
 * Every value of the cookie `name` in a `Cookie` header, in header order. A
 * browser may send several cookies with one name when their paths or domains
 * differ; a record of cookies keeps only one of them.
 */
export const cookieValues = ({ header, name }: CookieLookup) =>
	Array.filterMap(Str.split(";")(header), pair => {
		const parts = Str.split("=")(pair)

		return Str.trim(parts[0]) === name
			? Result.succeed(Str.trim(Array.join(parts.slice(1), "=")))
			: Result.failVoid
	})

/** Every well-formed seat secret the request carries, with its hash, in header order. */
export const heldSecrets = (headers: RequestHeaders) =>
	Effect.forEach(
		Array.getSomes(
			Array.map(
				cookieValues({
					header: Option.getOrElse(Option.fromNullishOr(headers.cookie), () => ""),
					name: seatCookie,
				}),
				value => Schema.decodeOption(SeatSecret)(value),
			),
		),
		secret => Effect.map(hashSecret(secret), hash => ({ secret, hash })),
		{ concurrency: 1 },
	)

/** Hashes of every well-formed seat secret the request carries, in header order. */
export const heldHashes = (headers: RequestHeaders) =>
	Effect.map(
		heldSecrets(headers),
		Array.map(({ hash }) => hash),
	)
