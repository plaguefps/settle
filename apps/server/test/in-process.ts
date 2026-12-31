// oxlint-disable effecttsgo/unstable-api-usage -- the worker is served through effect/http, and its random bytes come from effect/crypto.
import type { Accounts } from "../src/auth/accounts"
import * as Cloudflare from "@alchemy.run/cloudflare"
import { NodeCrypto } from "@effect/platform-node"
import { RuntimeContext } from "alchemy/RuntimeContext"
import {
	Deferred,
	Effect,
	Fiber,
	Layer,
	Option,
	Predicate,
	Queue,
	Random,
	type Scope,
	String as Str,
} from "effect"
import { SecureRandom } from "effect/crypto"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpEffect from "effect/http/HttpEffect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { vi } from "vite-plus/test"
import { gameRoom } from "../src/durable-objects/game-room/game-room"
import {
	readStored,
	type RoomState,
	type SocketSeat,
	writeStored,
} from "../src/durable-objects/game-room/room-state"
import { workerRoutes } from "../src/index"

/** The page's side of a connection, as the network calls it. */
export type Page = {
	readonly message: (frame: string) => void
	readonly closeFromRoom: (code: number, reason: string) => void
}

/** What the room hears on a socket it accepted. */
type Heard = {
	readonly message: (frame: string) => void
	readonly close: () => void
	readonly error: () => void
}

/** The room's end of a WebSocket. What it sends before the page connects waits for it. */
class RoomEnd {
	private page = Option.none<Page>()
	private readonly waiting: Array<(page: Page) => void> = []
	private attachment = Option.none<typeof SocketSeat.Encoded>()
	private closedByPage = false
	private closedByRoom = false
	private silent = false
	heard = Option.none<Heard>()

	private deliver(event: (page: Page) => void) {
		Option.match(this.page, { onNone: () => this.waiting.push(event), onSome: event })
	}

	connect(page: Page) {
		this.page = Option.some(page)

		for (const event of this.waiting.splice(0)) event(page)
	}

	/** As workerd reports it: closing once either end closed, closed once both did. */
	get readyState() {
		if (this.closedByPage && this.closedByRoom) return 3

		return this.closedByPage || this.closedByRoom ? 2 : 1
	}

	/** The page is gone, or answered the room's close. */
	end() {
		this.closedByPage = true
		Option.map(this.heard, heard => heard.close())
		this.heard = Option.none()
	}

	/** The page's machine is off the network: nothing arrives from it, not even a close. */
	silence() {
		this.silent = true
	}

	/** The connection broke. The runtime closes the socket only after the room heard of it. */
	fail() {
		this.page = Option.none()
		Option.map(this.heard, heard => heard.error())
		this.heard = Option.none()
	}

	send(frame: string) {
		// workerd refuses a send on a socket that closed.
		if (this.readyState !== 1) throw new Error("The socket is closed")
		this.deliver(page => page.message(frame))
	}

	close(code: number, reason: string) {
		if (this.closedByRoom) return
		this.closedByRoom = true

		if (this.closedByPage) return

		if (this.silent) return
		this.deliver(page => {
			page.closeFromRoom(code, reason)
			this.end()
		})
	}

	serializeAttachment(value: typeof SocketSeat.Encoded) {
		this.attachment = Option.some(structuredClone(value))
	}

	deserializeAttachment() {
		return Option.getOrThrow(this.attachment)
	}
}

/** The page's end, which an upgrade's response carries to the network. */
export class PageEnd {
	constructor(private readonly room: RoomEnd) {}

	connect(page: Page) {
		this.room.connect(page)
	}

	send(frame: string) {
		Option.map(this.room.heard, heard => heard.message(frame))
	}

	close() {
		this.room.end()
	}

	/** The connection breaks without a close. */
	fail() {
		this.room.fail()
	}

	/** The page stops answering, and the room is never told. */
	silence() {
		this.room.silence()
	}
}

/** workerd's pair: the page's end, then the room's. */
function WebSocketPair() {
	const room = new RoomEnd()

	return [new PageEnd(room), room]
}

/** The cookie that signs a browser in here. Its value is the player's name. */
export const accountCookie = "account"

/** Accounts without Better Auth, whose own routes nothing here asks for. */
const accounts: Accounts = {
	routes: Effect.die(new Error("No sign-in here")),
	current: Effect.map(HttpServerRequest, ({ cookies }) =>
		Option.map(Option.fromUndefinedOr(cookies[accountCookie]), name => ({
			id: `account-${name}`,
			name,
			avatar: Option.some("avatars/80351110224678912/a1b2"),
		})),
	),
	providers: [],
}

/** The one picture Discord has, and its address. */
export const picture = { bytes: Uint8Array.of(82, 73, 70, 70), key: "a1b2" } as const

const pictureUrl = `https://cdn.discordapp.com/avatars/80351110224678912/${picture.key}.webp?size=128`

const discord = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request, url) =>
		Effect.succeed(
			HttpClientResponse.fromWeb(
				request,
				url.href === pictureUrl ? new Response(picture.bytes) : new Response("", { status: 404 }),
			),
		),
	),
)

const switchingProtocols = 101

/** A Response that may switch protocols, which Node's own refuses. */
class WorkerResponse extends Response {
	readonly webSocket: Option.Option<PageEnd>

	constructor(...[body, init]: ConstructorParameters<typeof Response>) {
		const webSocket = Option.flatMap(Option.fromUndefinedOr(init), init =>
			"webSocket" in init && init.webSocket instanceof PageEnd
				? Option.some(init.webSocket)
				: Option.none(),
		)

		super(body, Option.isSome(webSocket) ? { ...init, status: 200 } : init)
		this.webSocket = webSocket

		// Node's own `status` is a getter, which it reads before this constructor has run.
		if (Option.isSome(webSocket))
			Object.defineProperty(this, "status", { value: switchingProtocols })
	}
}

/** The socket `response` opened, or none if the upgrade was refused. */
export const upgraded = (response: Response): Option.Option<PageEnd> =>
	response instanceof WorkerResponse ? response.webSocket : Option.none()

/** The native state workerd hands a Durable Object, as far as the room reaches into it. */
const durableObject = (heard: (socket: Cloudflare.RawWebSocket) => Heard) => {
	const stored = new Map<string, unknown>()
	const accepted = new Set<Cloudflare.RawWebSocket>()
	let alarm = Option.none<number>()

	const native = {
		storage: {
			get: (key: string) => Promise.resolve(stored.get(key)),
			put: <A>(key: string, value: A) => {
				stored.set(key, value)

				return Promise.resolve()
			},
			setAlarm: (at: number) => {
				alarm = Option.some(at)

				return Promise.resolve()
			},
			deleteAlarm: () => {
				alarm = Option.none()

				return Promise.resolve()
			},
			deleteAll: () => {
				stored.clear()

				return Promise.resolve()
			},
		},
		acceptWebSocket: (socket: Cloudflare.RawWebSocket) => {
			// The only pairs there are come from the fake `WebSocketPair`.
			if (!(socket instanceof RoomEnd)) throw new Error("Not a fake socket")
			accepted.add(socket)
			socket.heard = Option.some(heard(socket))
		},
		getWebSockets: () => [...accepted],
	}

	return {
		native,
		stored: () => Option.liftPredicate(Predicate.isString)(stored.get("room")),
		put: (room: string) => {
			stored.set("room", room)
		},
		forget: (socket: Cloudflare.RawWebSocket) => accepted.delete(socket),
		alarm: () => alarm,
		/** workerd clears the alarm before it runs the handler. */
		clearAlarm: () => {
			alarm = Option.none()
		},
	}
}

/**
 * The Backend worker and one GameRoom, running their real handlers in this process on the caller's
 * clock and scheduler. Faked: the Durable Object's storage, alarm, and sockets, its RPC stub, workerd's
 * `WebSocketPair` and 101 `Response`, and the source of random bytes.
 *
 * The room takes one event at a time, in the order they reached it. Seat A goes first in every game,
 * and the seats have the usual colors, so a test can script its opening and name its players.
 */
export const inProcessRoom = Effect.gen(function* () {
	yield* Effect.acquireRelease(
		Effect.sync(() =>
			vi.stubGlobal("WebSocketPair", WebSocketPair).stubGlobal("Response", WorkerResponse),
		),
		() => Effect.sync(() => vi.unstubAllGlobals()),
	)

	const random = yield* Random.Random.pipe(Random.withSeed("settle"))

	/**
	 * How many draws are still random. A start's one draw, of who goes first, takes zero: seat A. So do
	 * the draws of a creation after the first, which seeds the board: they deal the colors in order.
	 */
	let left = Infinity

	/** Runs an event whose draws take zero after the first `count`. */
	const drawing = <A, E, R>(count: number, event: Effect.Effect<A, E, R>) =>
		Effect.suspend(() => {
			left = count

			return event
		}).pipe(
			Effect.ensuring(
				Effect.sync(() => {
					left = Infinity
				}),
			),
		)

	const crypto = Layer.merge(
		NodeCrypto.layerDigest,
		Layer.succeed(
			SecureRandom.SecureRandom,
			SecureRandom.make(size => {
				const isRandom = left-- > 0

				return Uint8Array.from({ length: size }, () => (isRandom ? random.nextIntUnsafe() : 0))
			}),
		),
	)

	const inbox = yield* Queue.unbounded<Effect.Effect<void>>()

	const object = durableObject(socket => {
		/** workerd still lists an ended socket while the room handles its end. */
		const last = (event: Event<void, never>) =>
			hear(room => event(room).pipe(Effect.ensuring(Effect.sync(() => object.forget(socket)))))

		return {
			message: frame =>
				hear(room =>
					drawing(
						Predicate.isString(frame) && Str.includes('"kind":"start"')(frame) ? 0 : Infinity,
						room.webSocketMessage(Cloudflare.fromWebSocket(socket), frame),
					),
				),
			close: () => last(room => room.webSocketClose(Cloudflare.fromWebSocket(socket))),
			error: () => last(room => room.webSocketError(Cloudflare.fromWebSocket(socket))),
		}
	})

	const services = yield* Layer.build(
		Layer.mergeAll(
			crypto,
			// The bots' own choices, the same in every run.
			Layer.succeed(Random.Random, random),
			RuntimeContext.phantom,
			Layer.succeed(
				Cloudflare.DurableObjectState,
				// SAFETY: the room reaches only the members the fake has; any other is undefined and throws.
				Cloudflare.fromDurableObjectState(object.native as Cloudflare.NativeDurableObjectState),
			),
		),
	)

	const started = Effect.flatten(gameRoom).pipe(Effect.provideContext(services))

	let handlers = yield* started

	type Event<A, E, R = RuntimeContext> = (room: typeof handlers) => Effect.Effect<A, E, R>

	const hear = <E>(event: Event<void, E>) =>
		Queue.offerUnsafe(inbox, event(handlers).pipe(Effect.provideContext(services), Effect.orDie))

	const ask = <A, E>(
		event: Event<A, E, RuntimeContext | Cloudflare.DurableObjectState | Scope.Scope>,
	) =>
		Effect.gen(function* () {
			const answer = yield* Deferred.make<A, E>()

			yield* Queue.offer(
				inbox,
				event(handlers).pipe(
					Effect.scoped,
					Effect.provideContext(services),
					Deferred.into(answer),
					Effect.asVoid,
				),
			)

			return yield* Deferred.await(answer)
		})

	const events = yield* Queue.take(inbox).pipe(
		Effect.flatten,
		Effect.forever,
		Effect.forkScoped({ startImmediately: true }),
	)

	let named = Option.none<string>()

	const { fetch } = yield* workerRoutes(
		{
			getByName: code => {
				const only = Option.getOrElse(named, () => code)

				if (only !== code) throw new Error(`Only room ${only} runs here, not ${code}`)
				named = Option.some(only)

				return {
					create: (hash, sender) => ask(room => drawing(1, room.create(hash, sender))),
					claim: (hash, held, sender, probe) => ask(room => room.claim(hash, held, sender, probe)),
					avatar: key => ask(room => room.avatar(key)),
					fetch: request =>
						ask(room => room.fetch.pipe(Effect.provideService(HttpServerRequest, request))),
				}
			},
		},
		accounts,
	).pipe(Effect.provideContext(services), Effect.provide(discord))

	const context = yield* Effect.context<never>()

	return {
		/** Ends only with the defect of an event no caller waits on. */
		failed: Fiber.join(events),
		/** Answers a request as the Backend worker does. */
		fetch: HttpEffect.toWebHandlerWith<never, HttpServerRequest | Scope.Scope>(context)(
			fetch.pipe(Effect.provideContext(services)),
		),
		/** When the Durable Object wakes by itself, if an alarm is set. */
		alarm: object.alarm,
		/** Wakes it, as workerd does at the alarm's time. */
		wake: Effect.suspend(() => {
			object.clearAlarm()

			return ask(room => room.alarm())
		}),
		/** The room as the Durable Object stored it. */
		stored: Effect.suspend(() => readStored(object.stored())),
		/** The Durable Object sleeps, and wakes with `room` stored: a state play reaches only by chance. */
		wakeWith: (room: RoomState) =>
			Effect.gen(function* () {
				const text = yield* writeStored(room)
				object.put(text)
				handlers = yield* started
				yield* ask(woken => woken.alarm())
			}),
	}
})
