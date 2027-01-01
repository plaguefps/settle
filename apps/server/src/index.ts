// oxlint-disable effecttsgo/unstable-api-usage -- Alchemy types Worker fetch handlers on effect/http, and the room endpoints are served from effect/http-api.
import * as Cloudflare from "@alchemy.run/cloudflare"
import {
	AccountsApi,
	authPath,
	AvatarKey,
	avatarKeyPattern,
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
	standardSettings,
} from "@settle/protocol"
import { Array, Effect, Layer, Option, Result, Schema, Scope, String as Str } from "effect"
import * as FileSystem from "effect/FileSystem"
import { HttpApiBuilder, HttpApiSecurity } from "effect/http-api"
import * as Etag from "effect/http/Etag"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpPlatform from "effect/http/HttpPlatform"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Url from "effect/http/Url"
import * as Path from "effect/Path"
import { type Accounts, makeAccounts } from "./auth/accounts"
import { randomGuestName } from "./auth/guest-name"
import { avatarType, avatarUrl, profileOf, SenderText } from "./auth/profile"
import GameRoom, { clockScale } from "./durable-objects/game-room/game-room"
import { HandoverText, host } from "./durable-objects/game-room/room-state"
import { accountsDatabase } from "./persistence/accounts-database"
import { heldHashes, heldSecrets } from "./seat-cookies"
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

/**
 * True when the raw path holds a percent escape or a `;`, or does not parse.
 * The router decodes escapes and reads `;` as the start of a query, so either
 * could reach a route the literal path never named. The hand-written routing
 * matched the literal path and answered these with 404; a real `?query` is
 * not part of the path and still routes.
 */
const escapedPath = (url: string) =>
	Result.match(Url.fromString(url, "http://backend"), {
		onFailure: () => true,
		onSuccess: ({ pathname }) => Str.includes("%")(pathname) || Str.includes(";")(pathname),
	})

/** Matches the routes exactly, as the hand-written routing did. */
const routerConfig = {
	ignoreTrailingSlash: false,
	ignoreDuplicateSlashes: false,
	caseSensitive: true,
}

/** HttpApiBuilder serves files through HttpPlatform; a Worker has none, so its file system is empty. */
const platform = HttpPlatform.layer.pipe(
	Layer.provideMerge(Layer.mergeAll(Etag.layer, FileSystem.layerNoop({}), Path.layer)),
)

const sameOrigin = Layer.succeed(SameOrigin, httpEffect =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest.HttpServerRequest

		if (!requestOrigin(request.headers))
			return yield* ForbiddenOrigin.make({ kind: "forbidden-origin" })

		return yield* httpEffect
	}),
)

/** The rooms the routes reach, by code. */
export type Rooms = {
	readonly getByName: (
		code: string,
	) => Cloudflare.DurableObjectStub<
		Pick<GameRoom, "create" | "claim" | "handover" | "lead" | "avatar">
	>
}

/** How long Discord may take to hand over a picture. */
const picturePatience = "5 seconds"

/** The worker's handlers over `rooms` and `accounts`. Tests run it in-process over their own. */
export const workerRoutes = Effect.fnUntraced(function* (rooms: Rooms, accounts: Accounts) {
	const crypto = yield* Effect.context<Crypto>()
	const web = yield* HttpClient.HttpClient

	/**
	 * Who sent the request. Their seat keeps it, whatever becomes of the account. A guest, or a
	 * player whose own name shows nothing, gets a name drawn for them.
	 */
	const sender = Effect.gen(function* () {
		const account = yield* accounts.current
		const drawn = yield* randomGuestName

		return yield* Schema.encodeEffect(SenderText)({
			account: Option.map(account, ({ id }) => id),
			profile: account.pipe(
				Option.flatMap(profileOf),
				Option.orElseSome(() => ({ name: drawn, avatar: Option.none() })),
			),
		})
	}).pipe(Effect.orDie)

	const handlers = HttpApiBuilder.group(RoomsApi, "rooms", handlers =>
		handlers
			.handle("create", () =>
				Effect.gen(function* () {
					const code = yield* randomRoomCode
					const secret = yield* randomSecret
					const hash = yield* hashSecret(secret)
					const from = yield* sender
					const outcome = yield* rooms.getByName(code).create(hash, from, standardSettings)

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
					const from = yield* sender

					// The body still names a seat for older clients; the room assigns the lowest free one.
					const outcome = yield* rooms
						.getByName(code)
						.claim(hash, held, from, body.value.probe ? "probe" : "claim")

					if (outcome.kind !== "claimed") return yield* refusalError(outcome)

					// A browser that already holds a seat here keeps its cookie; only a fresh claim sets one.
					if (outcome.fresh) yield* withSeat(code, secret)

					return { code, seat: outcome.seat }
				}),
			)
			.handle("next", ({ params: { code }, request }) =>
				Effect.gen(function* () {
					const held = yield* heldSecrets(request.headers)
					const finished = rooms.getByName(code)
					const outcome = yield* finished.handover(Array.map(held, ({ hash }) => hash))

					if (outcome.kind !== "handover") return yield* refusalError(outcome)

					const {
						seat,
						hash,
						sender: seated,
						settings,
						next,
					} = yield* Schema.decodeEffect(HandoverText)(outcome.handover).pipe(Effect.orDie)

					const isHost = seat === host
					const from = yield* Schema.encodeEffect(SenderText)(seated).pipe(Effect.orDie)

					/**
					 * The caller's seat in the room at `code`. Their secret comes along, so two tabs of one
					 * browser, or a request sent twice, get the same seat. The host creates the room if it is
					 * not there, also when it was deleted since.
					 */
					const enter = Effect.fnUntraced(function* (code: RoomCode) {
						const room = rooms.getByName(code)

						if (isHost) {
							const created = yield* room.create(hash, from, settings)

							if (created.kind === "created") return host

							if (created.kind !== "room-exists") return yield* refusalError(created)
						}

						const claimed = yield* room.claim(hash, [], from, "follow")

						return claimed.kind === "claimed" ? claimed.seat : yield* refusalError(claimed)
					})

					const offered = Option.isSome(next) ? next.value : yield* randomRoomCode
					const offeredSeat = yield* enter(offered)

					// The others hear of the room only once it is there. One that another tab of the host
					// created first stands, and this one is deleted like any room nobody is in.
					const led = Option.isSome(next)
						? ({ kind: "next", code: offered } as const)
						: yield* finished.lead(offered)

					if (led.kind !== "next") return yield* refusalError(led)
					const taken = led.code === offered ? offeredSeat : yield* enter(led.code)

					// The handover is of a seat that one of these secrets holds.
					const { secret } = Option.getOrThrow(Array.findFirst(held, mine => mine.hash === hash))
					yield* withSeat(led.code, secret)

					return { code: led.code, seat: taken }
				}),
			),
	)

	const accountHandlers = HttpApiBuilder.group(AccountsApi, "accounts", handlers =>
		handlers.handle("current", () =>
			Effect.map(accounts.current, account => ({ account, providers: accounts.providers })),
		),
	)

	/** Better Auth checks the origin and method of its own requests. */
	const auth = HttpRouter.add("*", `${authPath}/*`, accounts.routes)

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

	/**
	 * A player's picture. It passes through here because Discord's own address for it names the
	 * player's account, and would show Discord the address of everyone at the table. A picture's
	 * key is its hash, so a browser may keep it.
	 */
	const avatar = HttpRouter.add(
		"GET",
		`/api/rooms/:code(${roomCodePattern})/avatars/:key(${avatarKeyPattern})`,
		Effect.gen(function* () {
			const { code, key } = yield* HttpRouter.schemaParams(
				Schema.Struct({ code: RoomCode, key: AvatarKey }),
			).pipe(Effect.orDie)

			const outcome = yield* rooms.getByName(code).avatar(key)

			if (outcome.kind !== "avatar") return notFound

			return yield* web.get(avatarUrl(outcome.avatar)).pipe(
				Effect.flatMap(HttpClientResponse.filterStatusOk),
				Effect.flatMap(response =>
					Effect.map(response.arrayBuffer, picture =>
						HttpServerResponse.uint8Array(new Uint8Array(picture), {
							contentType: avatarType(outcome.avatar),
							headers: {
								"cache-control": "private, max-age=86400",
								"x-content-type-options": "nosniff",
							},
						}),
					),
				),
				Effect.timeout(picturePatience),
				// The page shows the seat's colour alone instead.
				Effect.catch(error =>
					Effect.logWarning("Could not fetch a picture", error).pipe(Effect.as(notFound)),
				),
			)
		}),
	)

	// Init runs once per isolate, so the router is built once. Its scope lives as
	// long as the isolate, which has no teardown; nothing it holds needs closing.
	const isolate = yield* Scope.make()

	const routed = yield* HttpApiBuilder.layer(RoomsApi).pipe(
		Layer.merge(HttpApiBuilder.layer(AccountsApi)),
		Layer.merge(socket),
		Layer.merge(auth),
		Layer.merge(avatar),
		Layer.provide(handlers),
		Layer.provide(accountHandlers),
		Layer.provide(sameOrigin),
		Layer.provide(platform),
		HttpRouter.toHttpEffect,
		Effect.provideService(HttpRouter.RouterConfig, routerConfig),
		Effect.provideService(Scope.Scope, isolate),
	)

	return {
		fetch: Effect.gen(function* () {
			const request = yield* HttpServerRequest.HttpServerRequest

			if (escapedPath(request.url)) return notFound

			return yield* routed
		}).pipe(
			Effect.catchReason("HttpServerError", "RouteNotFound", () => Effect.succeed(notFound)),
			Effect.provideContext(crypto),
		),
	}
})

/**
 * HTTP entry for rooms and accounts. The site worker forwards `/api/*` here over a
 * service binding; this worker has no public URL of its own.
 */
export default class Backend extends Cloudflare.Worker<Backend>()(
	"Backend",
	{
		main: import.meta.url,
		workersDev: false,
		compatibility: { flags: ["nodejs_compat"] },
	},
	Effect.gen(function* () {
		const rooms = yield* GameRoom
		// Read during init so the deploy binds it into this worker's environment, where the
		// rooms it hosts read it. Only the environment the stack runs in sets it.
		yield* clockScale

		const accounts = yield* makeAccounts

		return yield* workerRoutes(rooms, accounts)
	}).pipe(Effect.provide([cryptoLayer, accountsDatabase, FetchHttpClient.layer])),
) {}
