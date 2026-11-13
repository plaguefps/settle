// oxlint-disable effecttsgo/unstable-api-usage -- Alchemy types Worker fetch handlers on effect/http.
import * as Cloudflare from "@alchemy.run/cloudflare"
import {
	ClaimSeat,
	type ClaimedSeat,
	type CreatedRoom,
	RoomCode,
	type RoomRefusal,
	roomPaths,
	seatCookie,
} from "@settle/protocol"
import { Effect, Option, Result, Schema } from "effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Url from "effect/http/Url"
import GameRoom from "./durable-objects/game-room/game-room"
import { heldHashes } from "./seat-cookies"
import {
	type Crypto,
	cryptoLayer,
	hashSecret,
	randomRoomCode,
	randomSecret,
	requestOrigin,
} from "./secrets"

const roomRoute = /^\/api\/rooms\/([^/]+)\/(seats|socket)$/

const refuse = (status: number, kind: RoomRefusal["kind"]) =>
	HttpServerResponse.jsonUnsafe({ kind } satisfies RoomRefusal, { status })

const statusOf = (kind: RoomRefusal["kind"]) =>
	kind === "no-room" ? 404 : kind === "malformed" ? 400 : kind === "room-unavailable" ? 503 : 409

/**
 * Sets the bearer seat secret, readable only by requests under the room's own
 * path. It outlives a browser restart so a player can rejoin for the whole game.
 */
const withSeat = (code: RoomCode, secret: string) =>
	HttpServerResponse.setCookie(seatCookie, secret, {
		path: roomPaths.scope(code),
		maxAge: "30 days",
		httpOnly: true,
		secure: true,
		sameSite: "strict",
	})

/**
 * HTTP entry for online rooms. The site worker forwards `/api/*` here over a
 * service binding; this worker has no public URL of its own.
 */
export default class Backend extends Cloudflare.Worker<Backend>()(
	"Backend",
	{ main: import.meta.url, workersDev: false },
	Effect.gen(function* () {
		const rooms = yield* GameRoom
		const crypto = yield* Effect.context<Crypto>()

		return {
			fetch: Effect.gen(function* () {
				const request = yield* HttpServerRequest.HttpServerRequest

				// An unparseable URL has no path, so it falls through to the not-found refusal.
				const path = Result.match(Url.fromString(request.url, "http://backend"), {
					onFailure: () => "",
					onSuccess: url => url.pathname,
				})

				if (path === roomPaths.create && request.method === "POST") {
					if (!requestOrigin(request.headers)) return refuse(403, "forbidden-origin")
					const code = yield* randomRoomCode
					const secret = yield* randomSecret
					const hash = yield* hashSecret(secret)
					const outcome = yield* rooms.getByName(code).create(hash)

					if (outcome.kind !== "created") return refuse(statusOf(outcome.kind), outcome.kind)

					return yield* HttpServerResponse.jsonUnsafe({
						code,
						seat: "A",
					} satisfies CreatedRoom).pipe(withSeat(code, secret))
				}

				const match = Option.fromNullishOr(roomRoute.exec(path))
				const code = Option.flatMap(match, ([, code]) => Schema.decodeUnknownOption(RoomCode)(code))

				if (Option.isNone(match) || Option.isNone(code)) return refuse(404, "not-found")
				const room = rooms.getByName(code.value)

				if (match.value[2] === "socket" && request.method === "GET")
					return yield* room.fetch(request)

				if (match.value[2] !== "seats" || request.method !== "POST") return refuse(404, "not-found")

				if (!requestOrigin(request.headers)) return refuse(403, "forbidden-origin")
				const body = yield* HttpServerRequest.schemaBodyJson(ClaimSeat).pipe(Effect.option)

				if (Option.isNone(body)) return refuse(400, "malformed")
				const held = yield* heldHashes(request.headers)
				const secret = yield* randomSecret
				const hash = yield* hashSecret(secret)
				// The body still names a seat for older clients; the room assigns the lowest free one.
				const outcome = yield* room.claim(hash, held)

				if (outcome.kind !== "claimed") return refuse(statusOf(outcome.kind), outcome.kind)

				const claimed = HttpServerResponse.jsonUnsafe({
					code: code.value,
					seat: outcome.seat,
				} satisfies ClaimedSeat)

				// A browser that already holds a seat here keeps its cookie; only a fresh claim sets one.
				return outcome.fresh ? yield* claimed.pipe(withSeat(code.value, secret)) : claimed
			}).pipe(Effect.provideContext(crypto), Effect.orDie),
		}
	}).pipe(Effect.provide(cryptoLayer)),
) {}
