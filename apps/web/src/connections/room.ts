import {
	roomPaths,
	ClientFrame,
	ServerFrame,
	type ClientMessage,
	type RoomCode,
	type View,
} from "@settle/protocol"
import {
	type Cause,
	Effect,
	Option,
	Order,
	Predicate,
	Queue,
	Schema,
	Stream,
	String as Str,
} from "effect"
import { ManagedResource, Subscription } from "foldkit"
import { Message } from "../main"

/** What the socket hands the room subscription: a raw text frame, or its close. */
type Inbound =
	| { readonly kind: "frame"; readonly text: string }
	| { readonly kind: "closed"; readonly code: number; readonly reason: string }

/** An open room socket and the frames it has received but nobody has read yet. */
export type RoomChannel = {
	readonly epoch: number
	readonly socket: WebSocket
	readonly inbox: Queue.Queue<Inbound, Cause.Done>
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

/** The socket URL for a room on the site origin, such as `http://127.0.0.1:5199`. */
export const socketUrl = ({ origin, code }: { readonly origin: string; readonly code: RoomCode }) =>
	`${Str.replace(/^http/, "ws")(origin)}${roomPaths.socket(code)}`

/**
 * Opens one WebSocket. Frames are queued from the first event, so a view the
 * room sends right after the upgrade waits for the subscription. The browser
 * sends the HttpOnly seat cookie with the upgrade; this code never reads it.
 */
const open = ({ url, epoch }: { readonly url: string; readonly epoch: number }) =>
	Effect.gen(function* () {
		const inbox = yield* Queue.unbounded<Inbound, Cause.Done>()

		const socket = yield* Effect.callback<WebSocket, SocketRefused>(resume => {
			const socket = new WebSocket(url)

			socket.addEventListener("message", event => {
				if (Predicate.isString(event.data))
					Queue.offerUnsafe(inbox, { kind: "frame", text: event.data })
			})

			socket.addEventListener("close", event => {
				Queue.offerUnsafe(inbox, { kind: "closed", code: event.code, reason: event.reason })
				Queue.endUnsafe(inbox)
				// Ignored once the socket has opened; the subscription reports that close instead.
				resume(Effect.fail(SocketRefused.make({ epoch })))
			})

			socket.addEventListener("open", () => resume(Effect.succeed(socket)))

			return Effect.sync(() => socket.close(1000, "cancelled"))
		})

		return { epoch, socket, inbox } satisfies RoomChannel
	})

const close = (channel: RoomChannel) =>
	Effect.try(() => channel.socket.close(1000, "released")).pipe(Effect.ignore)

const EpochOf = Schema.Struct({ epoch: Schema.Int })

/** Decodes each frame at the boundary. Nothing but a `ServerMessage` reaches the model. */
const toMessage =
	(epoch: number) =>
	(inbound: Inbound): Effect.Effect<Message> =>
		inbound.kind === "closed"
			? Effect.succeed(Message.ClosedSocket({ epoch, code: inbound.code, reason: inbound.reason }))
			: Schema.decodeEffect(ServerFrame)(inbound.text).pipe(
					Effect.map(message => Message.ReceivedFrame({ epoch, message })),
					Effect.orElseSucceed(() => Message.ReceivedMalformedFrame({ epoch })),
				)

const frames = (
	epoch: number,
): Stream.Stream<Message, never, ManagedResource.ServiceOf<typeof RoomSocket>> =>
	Stream.unwrap(
		RoomSocket.get.pipe(
			Effect.map(channel =>
				channel.epoch === epoch
					? Stream.mapEffect(Stream.fromQueue(channel.inbox), toMessage(epoch))
					: Stream.empty,
			),
			Effect.orElseSucceed((): Stream.Stream<Message> => Stream.empty),
		),
	)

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
			acquire: open,
			release: close,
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

/** Sends one client message on the open socket. Fails when no socket is open. */
export const sendMessage = (message: ClientMessage) =>
	Effect.gen(function* () {
		const channel = yield* RoomSocket.get
		const frame = yield* Schema.encodeEffect(ClientFrame)(message)

		if (channel.socket.readyState !== WebSocket.OPEN)
			return yield* SocketRefused.make({ epoch: channel.epoch })

		yield* Effect.try(() => channel.socket.send(frame))
	})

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
