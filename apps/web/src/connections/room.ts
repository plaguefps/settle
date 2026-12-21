import {
	roomPaths,
	ClientFrame,
	ServerFrame,
	type ClientMessage,
	type RoomCode,
	type RoomSnapshot,
} from "@settle/protocol"
import {
	Array,
	Context,
	Duration,
	Effect,
	Exit,
	Layer,
	Option,
	Order,
	Predicate,
	Ref,
	Schema,
	Scope,
	Stream,
	String as Str,
} from "effect"
import * as Socket from "effect/socket/Socket"
import { Subscription } from "effect/ui"
import { Message } from "../app/message"

/** An open room socket: its reader and writer, the scope that owns them, and whether it is still up. */
export type RoomChannel = {
	readonly epoch: number
	readonly reader: Socket.Reader
	readonly writer: Socket.Writer
	readonly scope: Scope.Closeable
	/** Cleared when the frames stream sees the socket end, so a send never reaches a dead socket. */
	readonly alive: Ref.Ref<boolean>
}

type RoomSocketService = { readonly current: Ref.Ref<Option.Option<RoomChannel>> }

/**
 * The socket the room Subscription holds open, for Commands that send on it.
 * Only the Subscription writes it: it sets the channel once open and clears
 * it when the socket ends or the Subscription stops.
 */
export class RoomSocket extends Context.Service<RoomSocket, RoomSocketService>()(
	"@settle/web/connections/room/RoomSocket",
) {}

export const roomSocketLayer = Option.none<RoomChannel>().pipe(
	Ref.make,
	Effect.map(current => ({ current })),
	Layer.effect(RoomSocket),
)

type SocketRefusedBrand = { readonly brand: unique symbol }

/** The browser refused or lost the upgrade before it opened. It reports no HTTP status. */
export class SocketRefused extends Schema.TaggedError<SocketRefused, SocketRefusedBrand>()(
	"SocketRefused",
	{
		epoch: Schema.Int,
	},
) {}

/** What the model asks of the connection: a socket at `url` for `epoch`. */
export const ConnectionRequest = Schema.Struct({
	url: Schema.String,
	epoch: Schema.Int,
})

export type ConnectionRequest = typeof ConnectionRequest.Type

type SocketUrlInput = {
	readonly origin: string
	readonly code: RoomCode
	readonly join: boolean
}

/**
 * The socket URL for a room on the site origin, such as `http://127.0.0.1:5199`.
 * `join` adds the protocol's join marker: only a join the player chose, or a
 * retry of one that has not opened, carries it, so only that socket takes back
 * a seat the bot is playing.
 */
export const socketUrl = ({ origin, code, join }: SocketUrlInput) =>
	`${Str.replace(/^http/, "ws")(origin)}${join ? roomPaths.join(code) : roomPaths.socket(code)}`

/** How long an upgrade may take before it counts as refused. */
const openTimeout = Duration.seconds(10)

/**
 * Opens one WebSocket through Effect's Socket module. Acquiring the reader
 * dials, attaches listeners before the open, and buffers every frame from the
 * first event, so a view the room sends right after the upgrade waits for the
 * subscription. The browser sends the HttpOnly seat cookie with the upgrade;
 * this code never reads it.
 */
export const openChannel = ({ url, epoch }: ConnectionRequest) =>
	Effect.gen(function* () {
		const scope = yield* Scope.make()

		const { reader, writer } = yield* Effect.gen(function* () {
			const socket = yield* Socket.makeWebSocket(url, { openTimeout })
			const reader = yield* socket.reader
			const writer = yield* socket.writer

			return { reader, writer }
		}).pipe(
			Scope.provide(scope),
			Effect.onError(cause => Scope.close(scope, Exit.failCause(cause))),
			Effect.mapError(() => SocketRefused.make({ epoch })),
		)

		const alive = yield* Ref.make(true)

		return { epoch, reader, writer, scope, alive } satisfies RoomChannel
	})

/** Closes the socket with code 1000, which the room treats as a normal leave. */
export const closeChannel = (channel: RoomChannel) => Scope.close(channel.scope, Exit.void)

/** Decodes each frame at the boundary. Nothing but a `ServerMessage` reaches the model. */
const toMessage =
	(epoch: number) =>
	(frame: string | Uint8Array): Effect.Effect<Message> =>
		Predicate.isString(frame)
			? Schema.decodeEffect(ServerFrame)(frame).pipe(
					Effect.map(message => Message.ReceivedFrame({ epoch, message })),
					Effect.orElseSucceed(() => Message.ReceivedMalformedFrame({ epoch })),
				)
			: // The room sends only text frames; a binary frame is reported, never decoded.
				Effect.succeed(Message.ReceivedMalformedFrame({ epoch }))

/**
 * The close the model learns when the socket ends. A close carries the room's
 * code and reason unchanged; any other failure after the open is reported as
 * 1006, an abnormal close with no reason.
 */
const closedMessage = (epoch: number, error: Socket.SocketError) =>
	error.reason._tag === "SocketCloseError"
		? Message.ClosedSocket({
				epoch,
				code: error.reason.code,
				reason: Option.getOrElse(Option.fromNullishOr(error.reason.closeReason), () => ""),
			})
		: Message.ClosedSocket({ epoch, code: 1006, reason: "" })

/** Every frame the socket delivers, then one close Message when it ends. */
const channelFrames = (channel: RoomChannel) =>
	Stream.fromEffectRepeat(channel.reader.pull).pipe(
		Stream.flattenArray,
		Stream.mapEffect(toMessage(channel.epoch)),
		Stream.catch(error =>
			channel.alive.pipe(
				Ref.set(false),
				Effect.as(closedMessage(channel.epoch, error)),
				Stream.fromEffect,
			),
		),
	)

/**
 * One socket for the epoch the model asks for: `OpenedSocket` once the
 * upgrade succeeds, every frame after it, then one `ClosedSocket`. A refused
 * upgrade is one `FailedSocket`. The socket closes with code 1000 when the
 * model stops asking, since the Subscription's key leaves the list.
 */
export const connect = ({ url, epoch }: ConnectionRequest) =>
	Stream.unwrap(
		Effect.gen(function* () {
			const { current } = yield* RoomSocket

			const opened = yield* Effect.exit(openChannel({ url, epoch }))

			if (Exit.isFailure(opened)) return Stream.make(Message.FailedSocket({ epoch }))

			const channel = opened.value
			yield* Ref.set(current, Option.some(channel))

			const release = Ref.update(current, held =>
				Option.filter(held, open => open !== channel),
			).pipe(Effect.andThen(closeChannel(channel)))

			return Stream.concat(
				Stream.make(Message.OpenedSocket({ epoch })),
				channelFrames(channel),
			).pipe(Stream.ensuring(release))
		}),
	)

/** The room connection, keyed by socket URL and epoch, while the model asks for one. */
export const roomSubscription = (request: Option.Option<ConnectionRequest>) =>
	Option.match(request, {
		onNone: () => false as const,
		onSome: request =>
			Subscription.make("roomSocket", [request.url, request.epoch], ([url, epoch]) =>
				connect({ url, epoch }),
			),
	})

/** How long a send may wait on the socket's writer before it counts as not connected. */
const writeWait = Duration.seconds(2)

type SendOnInput = {
	readonly channel: RoomChannel
	readonly message: ClientMessage
}

/**
 * Sends one client message on the open socket. Fails when no socket is open:
 * the Socket writer waits for an open socket rather than failing, so a socket
 * that has ended is refused here, and a write that cannot start times out.
 */
export const sendOn = ({ channel, message }: SendOnInput) =>
	Effect.gen(function* () {
		const frame = yield* Schema.encodeEffect(ClientFrame)(message)
		const alive = yield* Ref.get(channel.alive)

		if (!alive) return yield* SocketRefused.make({ epoch: channel.epoch })

		yield* channel.writer.write(frame).pipe(
			Effect.timeout(writeWait),
			Effect.mapError(() => SocketRefused.make({ epoch: channel.epoch })),
		)
	})

export const sendMessage = (message: ClientMessage) =>
	RoomSocket.pipe(
		Effect.service,
		Effect.flatMap(({ current }) =>
			current.pipe(
				Ref.get,
				Effect.flatMap(held =>
					Option.match(held, {
						onNone: () => Effect.fail(SocketRefused.make({ epoch: -1 })),
						onSome: channel => sendOn({ channel, message }),
					}),
				),
			),
		),
	)

/** A snapshot's place in the order the room sent them: its version, generation and revision. */
const viewOrder = (snapshot: RoomSnapshot) => {
	const { stage } = snapshot

	return [
		snapshot.version,
		stage.kind === "lobby" ? -1 : stage.view.generation,
		stage.kind === "playing" ? stage.view.revision : -1,
	] as const
}

/** Names a snapshot. A newer snapshot has another name; new clocks for the same snapshot do not. */
export const viewName = (snapshot: RoomSnapshot) =>
	Array.join(Array.map(viewOrder(snapshot), String), ":")

const keyOrder = Order.Tuple([Order.Number, Order.Number, Order.Number])

type IsNewerInput = {
	readonly held: Option.Option<RoomSnapshot>
	readonly incoming: RoomSnapshot
}

/**
 * True when `incoming` is newer than the snapshot held. Snapshots are ordered by the
 * room version, then generation and revision; an equal or older snapshot is a
 * duplicate or arrived out of order, and is dropped.
 */
export const isNewer = ({ held, incoming }: IsNewerInput) =>
	Option.match(held, {
		onNone: () => true,
		onSome: held => Order.isGreaterThan(keyOrder)(viewOrder(incoming), viewOrder(held)),
	})
