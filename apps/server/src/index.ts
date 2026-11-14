// oxlint-disable effecttsgo/unstable-api-usage -- Alchemy types Worker fetch handlers on effect/http, and the room endpoints are served from effect/http-api.
import * as Cloudflare from "@alchemy.run/cloudflare"
import {
	ClaimSeat,
	ForbiddenOrigin,
	MalformedRequest,
	RoomCode,
	roomCodePattern,
	type RoomRefusal,
	refusalError,
	roomPaths,
	RoomsApi,
	SameOrigin,
	seatCookie,
} from "@settle/protocol"
import { Effect, Layer, Option, Schema } from "effect"
import * as FileSystem from "effect/FileSystem"
import { HttpApiBuilder, HttpApiSecurity } from "effect/http-api"
import * as Etag from "effect/http/Etag"
import * as HttpPlatform from "effect/http/HttpPlatform"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Path from "effect/Path"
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

/** The seat secret is an API key carried in the room-scoped seat cookie. */
const seatKey = HttpApiSecurity.apiKey({ key: seatCookie, in: "cookie" })

/**
 * Sets the bearer seat secret on the response, readable only by requests under
 * the room's own path. It outlives a browser restart so a player can rejoin for
 * the whole game.
 */
const withSeat = (code: RoomCode, secret: string) =>
	HttpApiBuilder.securitySetCookie(seatKey, secret, {
		path: roomPaths.scope(code),
		maxAge: "30 days",
		httpOnly: true,
		secure: true,
		sameSite: "strict",
	})

const notFound = HttpServerResponse.jsonUnsafe({ kind: "not-found" } satisfies RoomRefusal, {
	status: 404,
})

/** Matches the routes exactly, as the hand-written routing did. */
const routerConfig = {
	ignoreTrailingSlash: false,
	ignoreDuplicateSlashes: false,
	caseSensitive: true,
}

/**
 * Workers serve no files, so the file system and HttpPlatform's file responses
 * are stubbed, as in Alchemy's own state-store worker. No compression
 * algorithm is advertised.
 */
const platform = Layer.succeed(HttpPlatform.HttpPlatform, {
	platform: "web",
	compression: {
		algorithms: new Set<HttpPlatform.CompressionAlgorithm>(),
		compressResponse: Effect.succeed,
	},
	fileResponse: () => Effect.die("HttpPlatform.fileResponse is not supported in a Worker"),
	fileWebResponse: () => Effect.die("HttpPlatform.fileWebResponse is not supported in a Worker"),
})

const sameOrigin = Layer.succeed(SameOrigin, httpEffect =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest.HttpServerRequest

		if (!requestOrigin(request.headers))
			return yield* ForbiddenOrigin.make({ kind: "forbidden-origin" })

		return yield* httpEffect
	}),
)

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

		const handlers = HttpApiBuilder.group(RoomsApi, "rooms", handlers =>
			handlers
				.handle("create", () =>
					Effect.gen(function* () {
						const code = yield* randomRoomCode
						const secret = yield* randomSecret
						const hash = yield* hashSecret(secret)
						const outcome = yield* rooms.getByName(code).create(hash)

						if (outcome.kind !== "created") return yield* refusalError(outcome)
						yield* withSeat(code, secret)

						return { code, seat: "A" } as const
					}),
				)
				// Raw, so the body decodes as JSON whatever its content type, as before.
				.handleRaw("claim", ({ params: { code }, request }) =>
					Effect.gen(function* () {
						const body = yield* HttpServerRequest.schemaBodyJson(ClaimSeat).pipe(Effect.option)

						if (Option.isNone(body)) return yield* MalformedRequest.make({ kind: "malformed" })
						const held = yield* heldHashes(request.headers)
						const secret = yield* randomSecret
						const hash = yield* hashSecret(secret)
						// The body still names a seat for older clients; the room assigns the lowest free one.
						const outcome = yield* rooms.getByName(code).claim(hash, held)

						if (outcome.kind !== "claimed") return yield* refusalError(outcome)

						// A browser that already holds a seat here keeps its cookie; only a fresh claim sets one.
						if (outcome.fresh) yield* withSeat(code, secret)

						return { code, seat: outcome.seat }
					}),
				),
		)

		/**
		 * The socket upgrade is not an API endpoint: the raw request, cookies and
		 * upgrade headers included, goes to the room, which checks its origin and
		 * seat and answers with the 101 itself.
		 */
		const socket = HttpRouter.add(
			"GET",
			`/api/rooms/:code(${roomCodePattern})/socket`,
			Effect.gen(function* () {
				const request = yield* HttpServerRequest.HttpServerRequest

				// The router also answers HEAD from GET routes; only a GET reaches the room.
				if (request.method !== "GET") return notFound
				const { code } = yield* HttpRouter.schemaParams(Schema.Struct({ code: RoomCode }))

				return yield* rooms.getByName(code).fetch(request)
			}).pipe(Effect.orDie),
		)

		return {
			fetch: HttpApiBuilder.layer(RoomsApi).pipe(
				Layer.merge(socket),
				Layer.provide(handlers),
				Layer.provide(sameOrigin),
				Layer.provide([Etag.layer, platform, FileSystem.layerNoop({}), Path.layer]),
				HttpRouter.toHttpEffect,
				Effect.map(httpEffect =>
					httpEffect.pipe(
						Effect.catchReason("HttpServerError", "RouteNotFound", () => Effect.succeed(notFound)),
						Effect.provideContext(crypto),
					),
				),
				Effect.provideService(HttpRouter.RouterConfig, routerConfig),
			),
		}
	}).pipe(Effect.provide(cryptoLayer)),
) {}
