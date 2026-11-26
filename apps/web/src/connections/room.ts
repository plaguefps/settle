import { BrowserSocket } from "@effect/platform-browser"
import {
	roomPaths,
	ClientFrame,
	ServerFrame,
	type ClientMessage,
	type RoomCode,
	type View,
} from "@settle/protocol"
import {
	Duration,
	Effect,
	Exit,
	Option,
	Order,
	Predicate,
	Ref,
	Schedule,
	Schema,
	Scope,
	Stream,
	String as Str,
} from "effect"
// oxlint-disable effecttsgo/unstable-api-usage -- The room socket uses Effect's Socket module, marked unstable in effect 4.1.4.
import * as Socket from "effect/socket/Socket"
import { ManagedResource, Subscription } from "foldkit"
import { Message } from "../message"

/** An open room socket: its reader and writer, the scope that owns them, and whether it is still up. */
export type RoomChannel = {
	readonly epoch: number
	readonly reader: Socket.Reader
	readonly writer: Socket.Writer
	readonly scope: Scope.Closeable
	/** Cleared when the frames stream sees the socket end, so a send never reaches a dead socket. */
	readonly alive: Ref.Ref<boolean>
}

export const RoomSocket = ManagedResource.tag<RoomChannel>()("RoomSocket")

/** The browser refused or lost the upgrade before it opened. It reports no HTTP status. */
export class SocketRefused extends Schema.TaggedError<
	SocketRefused,
	{ readonly brand: unique symbol }
>()("SocketRefused", {
	epoch: Schema.Int,
}) {}

/** What the model asks of the connection: a socket for `epoch`, and whether it is open yet. */
export const ConnectionRequest = Schema.Struct({
	url: Schema.String,
	epoch: Schema.Int,
	open: Schema.Boolean,
})

export type ConnectionRequest = typeof ConnectionRequest.Type

/**
 * The socket URL for a room on the site origin, such as `http://127.0.0.1:5199`.
 * `join` adds the protocol's join marker: only a socket the player chose to
 * open carries it, so only that socket takes back a seat the bot is playing.
 */
export const socketUrl = ({
	origin,
	code,
	join,
}: {
	readonly origin: string
	readonly code: RoomCode
	readonly join: boolean
}) => `${Str.replace(/^http/, "ws")(origin)}${join ? roomPaths.join(code) : roomPaths.socket(code)}`

/** How long an upgrade may take before it counts as refused. */
const openTimeout = Duration.seconds(10)

/**
 * Opens one WebSocket through Effect's Socket module. Acquiring the reader
 * dials, attaches listeners before the open, and buffers every frame from the
 * first event, so a view the room sends right after the upgrade waits for the
 * subscription. The browser sends the HttpOnly seat cookie with the upgrade;
 * this code never reads it.
 */
export const openChannel = ({ url, epoch }: { readonly url: string; readonly epoch: number }) =>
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

const EpochOf = Schema.Struct({ epoch: Schema.Int })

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
			Stream.fromEffect(
				Ref.set(channel.alive, false).pipe(Effect.as(closedMessage(channel.epoch, error))),
			),
		),
	)

/** How long the frames subscription waits for its epoch's socket to be acquired. */
const acquireWait = Duration.seconds(15)

/**
 * Frames from the socket acquired for `epoch`. A model restored while open
 * starts this before its socket exists, so it waits for that acquisition
 * instead of ending on an empty stream. A failed acquisition is reported by
 * the managed resource itself, so giving up here emits nothing.
 */
export const framesFrom = <E, R>({
	get,
	epoch,
}: {
	readonly get: Effect.Effect<RoomChannel, E, R>
	readonly epoch: number
}): Stream.Stream<Message, never, R> =>
	Stream.unwrap(
		get.pipe(
			Effect.filterOrFail(
				channel => channel.epoch === epoch,
				channel => SocketRefused.make({ epoch: channel.epoch }),
			),
			Effect.retry(Schedule.spaced(Duration.millis(50))),
			Effect.timeout(acquireWait),
			Effect.map(channelFrames),
			Effect.orElseSucceed((): Stream.Stream<Message> => Stream.empty),
		),
	)

const frames = (
	epoch: number,
): Stream.Stream<Message, never, ManagedResource.ServiceOf<typeof RoomSocket>> =>
	framesFrom({ get: RoomSocket.get, epoch })

/**
 * The room connection: one socket per connection epoch, owned by Foldkit.
 * The socket is a managed resource while the model asks for it, and a
 * subscription turns its frames into Messages once it is open.
 */
export const roomConnection = <Model>(
	request: (model: Model) => Option.Option<ConnectionRequest>,
) => ({
	managedResources: ManagedResource.make<Model, Message>()(entry => ({
		roomSocket: entry(Schema.Option(Schema.Struct({ url: Schema.String, epoch: Schema.Int })), {
			resource: RoomSocket,
			modelToMaybeRequirements: model =>
				Option.map(request(model), ({ url, epoch }) => ({ url, epoch })),
			acquire: request =>
				openChannel(request).pipe(Effect.provide(BrowserSocket.layerWebSocketConstructor)),
			release: closeChannel,
			onAcquired: channel => Message.OpenedSocket({ epoch: channel.epoch }),
			onReleased: () => Message.ReleasedSocket(),
			onAcquireError: error =>
				Message.FailedSocket({
					epoch: Option.match(Schema.decodeUnknownOption(EpochOf)(error), {
						onNone: () => -1,
						onSome: ({ epoch }) => epoch,
					}),
				}),
		}),
	})),
	subscriptions: Subscription.make<Model, Message, ManagedResource.ServiceOf<typeof RoomSocket>>()(
		entry => ({
			roomFrames: entry(
				{ epoch: Schema.Option(Schema.Int) },
				{
					modelToDependencies: model => ({
						epoch: Option.map(
							Option.filter(request(model), ({ open }) => open),
							({ epoch }) => epoch,
						),
					}),
					dependenciesToStream: ({ epoch }) =>
						Option.match(epoch, { onNone: () => Stream.empty, onSome: frames }),
				},
			),
		}),
	),
})

/** How long a send may wait on the socket's writer before it counts as not connected. */
const writeWait = Duration.seconds(2)

/**
 * Sends one client message on the open socket. Fails when no socket is open:
 * the Socket writer waits for an open socket rather than failing, so a socket
 * that has ended is refused here, and a write that cannot start times out.
 */
export const sendOn = ({
	channel,
	message,
}: {
	readonly channel: RoomChannel
	readonly message: ClientMessage
}) =>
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
	Effect.flatMap(RoomSocket.get, channel => sendOn({ channel, message }))

const viewKey = (frame: View) => {
	const { view } = frame

	return [
		frame.version,
		view.kind === "lobby" ? -1 : view.view.generation,
		view.kind === "playing" ? view.view.revision : -1,
	] as const
}

const keyOrder = Order.Tuple([Order.Number, Order.Number, Order.Number])

/**
 * True when `incoming` is newer than the view held. Views are ordered by the
 * room version, then generation and revision; an equal or older view is a
 * duplicate or arrived out of order, and is dropped.
 */
export const isNewer = ({
	held,
	incoming,
}: {
	readonly held: Option.Option<View>
	readonly incoming: View
}) =>
	Option.match(held, {
		onNone: () => true,
		onSome: held => Order.isGreaterThan(keyOrder)(viewKey(incoming), viewKey(held)),
	})
