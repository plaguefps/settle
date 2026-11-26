// oxlint-disable effecttsgo/unstable-api-usage -- The room client derives from effect/http-api over effect/http's HttpClient.
import type * as HttpClientError from "effect/http/HttpClientError"
import { Clipboard } from "@effect/platform-browser"
import { Command, Component } from "@effect/ui"
import {
	MaritimeAttempt,
	PlayDevelopmentAttempt,
	SeatId,
	TurnToken,
	type PlayerView,
	type SetupAttempt,
	TradeOffer,
	type TurnAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import {
	ClientMessage,
	type LastAction,
	MessageId,
	type Rejection,
	inactiveClose,
	removedClose,
	RoomCode,
	RoomsApi,
	View,
	type RoomView,
} from "@settle/protocol"
import {
	Array,
	type Cause,
	Duration,
	Effect,
	Match,
	Option,
	Result,
	Layer,
	Schema,
	String as Str,
} from "effect"
import { HttpClient } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { BoardAnimation, BoardAttempt } from "./board-renderer"
import {
	isNewer,
	RoomSocket,
	sendMessage,
	socketUrl,
	type ConnectionRequest,
} from "./connections/room"
import {
	BuildKind,
	formatTerms,
	Message,
	parseDiscard,
	parseTrade,
	TradeContext,
	TradeDraft,
	DiscardDraft,
	tradeAttempt,
} from "./message"

const UiFields = {
	developmentChoice: Schema.Option(PlayDevelopmentAttempt),
	tradeDraft: Schema.Option(TradeDraft),
	selectedMaritime: Schema.Option(MaritimeAttempt),
	discardDraft: Schema.Option(DiscardDraft),
	animationRequests: Schema.Array(BoardAnimation),
	placementError: Schema.Option(Schema.String),
	selectedAttempt: Schema.Option(BoardAttempt),
	buildKind: BuildKind,
	log: Schema.Array(Schema.String),
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
}

const initialUi = {
	developmentChoice: Option.none(),
	discardDraft: Option.none(),
	tradeDraft: Option.none(),
	selectedMaritime: Option.none(),
	animationRequests: [],
	placementError: Option.none(),
	selectedAttempt: Option.none(),
	buildKind: "road",
	log: [],
	isTopologyVisible: false,
	renderError: Option.none(),
} as const

/** The room socket's state as this browser sees it. */
export const Connection = Schema.Union([
	/** No socket: no room yet, or this browser holds no seat in it. */
	Schema.Struct({ kind: Schema.Literal("idle") }),
	Schema.Struct({
		kind: Schema.Literal("connecting"),
		epoch: Schema.Int,
		attempt: Schema.Int,
		/** True once this browser is known to hold a seat, so a failure means retry, not join. */
		seated: Schema.Boolean,
	}),
	/** `attempt` counts the failures before this open; it resets once the socket has held. */
	Schema.Struct({ kind: Schema.Literal("open"), epoch: Schema.Int, attempt: Schema.Int }),
	Schema.Struct({ kind: Schema.Literal("waiting"), epoch: Schema.Int, attempt: Schema.Int }),
	/** The room answered `room-unavailable`. Retrying waits for the player. */
	Schema.Struct({ kind: Schema.Literal("unavailable") }),
	/**
	 * Stopped until the player acts. `seat-unknown`: the room closed the socket
	 * because it no longer knows this browser's seat. `seat-mismatch`: the room
	 * sent a view for a seat this browser does not hold, which was not shown.
	 * `socket-refused`: a claim returned this browser's seat, yet the room kept
	 * refusing its socket. `removed`: the host removed this browser's seat; only
	 * opening the invite link again can seat it. `inactive`: the seat's turn
	 * clock ran out, so the room disconnected it and a bot plays it; Join again
	 * takes the seat back.
	 */
	Schema.Struct({
		kind: Schema.Literal("stopped"),
		reason: Schema.Literals([
			"seat-unknown",
			"seat-mismatch",
			"socket-refused",
			"removed",
			"inactive",
		]),
	}),
	/** A probe claim was refused with this room refusal kind. Retrying would not help. */
	Schema.Struct({ kind: Schema.Literal("refused"), refusal: Schema.String }),
])

export type Connection = typeof Connection.Type

/** At most one HTTP room request is in flight; claims are never sent in parallel. */
export const RoomRequest = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("none") }),
	Schema.Struct({ kind: Schema.Literal("creating") }),
	Schema.Struct({ kind: Schema.Literal("claiming") }),
	/** A claim sent only to learn why the socket keeps failing; see {@link probeAfter}. */
	Schema.Struct({ kind: Schema.Literal("probing") }),
])

export type RoomRequest = typeof RoomRequest.Type

/**
 * Online play. The room owns the game; this browser holds only the latest
 * view the room sent its seat, never a `Game` or a `Setup`.
 */
export const OnlineModel = Schema.Struct({
	...UiFields,
	origin: Schema.String,
	code: Schema.Option(RoomCode),
	request: RoomRequest,
	connection: Connection,
	/** The highest connection epoch used so far. Stale socket events name older epochs. */
	epoch: Schema.Int,
	/**
	 * The connection epoch whose socket carries the join marker, if any. Only a
	 * socket the player chose to open has it: the first one after a page load,
	 * and Join again. A reconnect after a drop gets a new epoch without it, so
	 * the room closes it for inactivity rather than hand an absent seat back.
	 */
	joining: Schema.Option(Schema.Int),
	/** This browser's seat in the room, once a claim, the creation, or a view has named it. */
	seat: Schema.Option(SeatId),
	held: Schema.Option(View),
	nextId: MessageId,
	/** The submit awaiting `Accepted` or `Rejected`. Controls stay disabled until it resolves. */
	pending: Schema.Option(MessageId),
	/** Room-level status: connection loss, refusals, and copy results. */
	notice: Schema.Option(Schema.String),
	/**
	 * Socket attempts in a row that failed before opening, and whether a probe
	 * claim since the last open returned this browser's own seat.
	 */
	refusals: Schema.Struct({ unopened: Schema.Int, confirmed: Schema.Boolean }),
})

export type OnlineModel = typeof OnlineModel.Type

const host: SeatId = "A"

const noRefusals = { unopened: 0, confirmed: false }

export const initOnline = ({
	origin,
	code,
}: {
	readonly origin: string
	readonly code: Option.Option<RoomCode>
}): OnlineModel => ({
	...initialUi,
	origin,
	code,
	request: { kind: "none" },
	connection: Option.isSome(code)
		? { kind: "connecting", epoch: 1, attempt: 0, seated: false }
		: { kind: "idle" },
	epoch: Option.isSome(code) ? 1 : 0,
	joining: Option.isSome(code) ? Option.some(1) : Option.none(),
	seat: Option.none(),
	held: Option.none(),
	nextId: 1,
	pending: Option.none(),
	notice: Option.none(),
	refusals: noRefusals,
})

/** What the room connection needs from the model, if anything. */
export const connectionRequest = (model: OnlineModel): Option.Option<ConnectionRequest> => {
	const { connection } = model

	if (Option.isNone(model.code) || (connection.kind !== "connecting" && connection.kind !== "open"))
		return Option.none()

	return Option.some({
		url: socketUrl({
			origin: model.origin,
			code: model.code.value,
			join: Option.contains(model.joining, connection.epoch),
		}),
		epoch: connection.epoch,
		open: connection.kind === "open",
	})
}

export const inviteLink = (model: OnlineModel) =>
	Option.map(model.code, code => `${model.origin}/r/${code}`)

/** The player view this browser holds, while the room is in play. */
export const heldPlayer = (model: OnlineModel): Option.Option<PlayerView> =>
	Option.flatMap(model.held, frame =>
		frame.view.kind === "playing" ? Option.some(frame.view.view) : Option.none(),
	)

const reconnectDelay = (attempt: number) =>
	Duration.millis(Math.min(500 * 2 ** (attempt - 1), 8000))

/** After this many failed connects in a row, the banner also offers to join again. */
export const joinOfferAttempts = 3

/**
 * After this many socket attempts in a row fail before opening, the tab sends
 * one claim to learn why: a browser cannot read the upgrade's HTTP status.
 * After a probe returns this browser's own seat, this many more failures stop
 * retrying.
 */
export const probeAfter = 3

/**
 * Room refusals that retrying the socket cannot fix, and the control each
 * offers. `room-unavailable` keeps its own state, which offers Reconnect.
 */
const refusalControl = (refusal: string) =>
	Match.value(refusal).pipe(
		Match.when("ambiguous-seat", () => Option.some("join" as const)),
		Match.whenOr("no-room", "started", "seat-taken", () => Option.some("leave" as const)),
		Match.whenOr("forbidden-origin", "malformed", "not-found", "no-seat", "room-exists", () =>
			Option.some("reload" as const),
		),
		Match.orElse(() => Option.none()),
	)

/** The control a refused tab offers: Join again, Reload the room, or Start a new room. */
export const refusedControl = (connection: Connection) =>
	connection.kind === "refused" ? refusalControl(connection.refusal) : Option.none()

/** Whether the banner's only way forward is the link to start a new room. */
export const offersLeave = (connection: Connection) =>
	Option.contains(refusedControl(connection), "leave") ||
	(connection.kind === "stopped" && connection.reason === "removed")

/** Shown when the host removed this browser's seat. */
export const removedText = "The host removed you from the room."

/** Shown when the room disconnected this browser because its seat's turn clock ran out. */
export const inactiveText =
	"You were disconnected for inactivity: your turn ran out of time. A bot is playing your seat. Join again to take it back."

/** Whether the room disconnected this browser for inactivity. Only the player's Join again reconnects it. */
export const isInactive = (connection: Connection) =>
	connection.kind === "stopped" && connection.reason === "inactive"

/**
 * How long a sent action may wait for `Accepted` or `Rejected`. The room
 * answers in tens of milliseconds, a wake from hibernation adds about ten,
 * and a cold start on a real deploy can add a few seconds. Ten seconds
 * covers those with margin; past it the socket is treated as half-open.
 */
export const replyTimeout = Duration.seconds(10)

/** How long a socket must stay open before its reconnect backoff starts over. */
export const stableAfter = Duration.seconds(5)

/** A room refusal names its kind; anything else is a failed request. */
type RoomRequestError =
	| { readonly kind: string }
	| HttpClientError.HttpClientError
	| Schema.SchemaError
	| Cause.TimeoutError

/**
 * Names an HTTP room request failure honestly: the room refused it, the
 * request never reached the server, or the server answered with something
 * this page cannot read.
 */
const requestFailure = (error: RoomRequestError) =>
	"kind" in error
		? error.kind
		: error._tag === "TimeoutError" ||
			  (error._tag === "HttpClientError" && error.reason._tag === "TransportError")
			? "network"
			: "unexpected-response"

/**
 * How long a create or claim request may take. A server that accepts the
 * connection but never answers would otherwise leave the button on
 * "Joining…" with no way forward.
 */
export const requestTimeout = Duration.seconds(10)

/** The room endpoints on the page's own origin. */
const roomsClient = (origin: string) =>
	Effect.map(HttpApiClient.make(RoomsApi, { baseUrl: origin }), client => client.rooms)

/** Captures the HttpClient once per Layer build and gives it to each run. */
const withHttpClient = <Args, A>(
	body: (args: Args) => Effect.Effect<A, never, HttpClient.HttpClient>,
) =>
	Effect.map(
		Effect.service(HttpClient.HttpClient),
		client => (args: Args) => body(args).pipe(Effect.provideService(HttpClient.HttpClient, client)),
	)

export class CreateRoom extends Command.Service<CreateRoom>()("rooms/CreateRoom", {
	args: { origin: Schema.String },
	success: Message,
}) {
	static readonly layer = this.toLayer(
		withHttpClient(({ origin }: { readonly origin: string }) =>
			Effect.gen(function* () {
				const rooms = yield* roomsClient(origin)
				const created = yield* rooms.create()

				return Message.CreatedRoom({ code: created.code })
			}).pipe(
				Effect.timeout(requestTimeout),
				Effect.catch(error =>
					Effect.succeed(Message.FailedCreateRoom({ reason: requestFailure(error) })),
				),
				Effect.catchDefect(() =>
					Effect.succeed(Message.FailedCreateRoom({ reason: "client-error" })),
				),
			),
		),
	)
}

export class ClaimSeat extends Command.Service<ClaimSeat>()("rooms/ClaimSeat", {
	args: { origin: Schema.String, code: RoomCode, seat: SeatId },
	success: Message,
}) {
	static readonly layer = this.toLayer(
		withHttpClient(
			({
				origin,
				code,
				seat,
			}: {
				readonly origin: string
				readonly code: RoomCode
				readonly seat: SeatId
			}) =>
				Effect.gen(function* () {
					const rooms = yield* roomsClient(origin)
					const claimed = yield* rooms.claim({ params: { code }, payload: { seat } })

					return Message.ClaimedSeat({ seat: claimed.seat })
				}).pipe(
					Effect.timeout(requestTimeout),
					Effect.catch(error =>
						Effect.succeed(Message.RefusedClaim({ seat, reason: requestFailure(error) })),
					),
					Effect.catchDefect(() =>
						Effect.succeed(Message.RefusedClaim({ seat, reason: "client-error" })),
					),
				),
		),
	)
}

export class SendFrame extends Command.Service<SendFrame>()("rooms/SendFrame", {
	args: { message: ClientMessage },
	success: Message,
	// Sends leave in the order update issued them.
	mode: "queue",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(RoomSocket),
			socket =>
				({ message }) =>
					sendMessage(message).pipe(
						Effect.provideService(RoomSocket, socket),
						Effect.as(Message.SentFrame({ id: message.id })),
						Effect.catch(error =>
							Effect.succeed(
								Message.FailedSend({
									id: message.id,
									reason: error._tag === "SchemaError" ? "encode" : "not-connected",
								}),
							),
						),
						Effect.catchDefect(() =>
							Effect.succeed(Message.FailedSend({ id: message.id, reason: "not-connected" })),
						),
					),
		),
	)
}

/** Fires once a sent action has waited {@link replyTimeout}; update ignores it if the reply came. */
export const AwaitReply = Command.make("AwaitReply", { args: { id: MessageId } }, ({ id }) =>
	Effect.sleep(replyTimeout).pipe(Effect.as(Message.TimedOutReply({ id }))),
)

/** Fires once a socket has stayed open for {@link stableAfter}. */
export const ConfirmStable = Command.make(
	"ConfirmStable",
	{ args: { epoch: Schema.Int } },
	({ epoch }) => Effect.sleep(stableAfter).pipe(Effect.as(Message.HeldConnection({ epoch }))),
)

/** Stale timers are harmless: update matches the epoch, so none is interrupted. */
export const WaitToReconnect = Command.make(
	"WaitToReconnect",
	{ args: { epoch: Schema.Int, attempt: Schema.Int } },
	({ epoch, attempt }) =>
		Effect.sleep(reconnectDelay(attempt)).pipe(Effect.as(Message.ElapsedReconnectDelay({ epoch }))),
)

/** Loads the room page again, so the tab starts over exactly as on a fresh visit. */
export const ReloadRoom = Command.make(
	"ReloadRoom",
	{ args: { href: Schema.String } },
	({ href }) => Effect.sync(() => window.location.assign(href)).pipe(Effect.as(Component.noop)),
)

export const ReplaceUrl = Command.make("ReplaceUrl", { args: { url: Schema.String } }, ({ url }) =>
	Effect.sync(() => window.history.replaceState(window.history.state, "", url)).pipe(
		Effect.as(Component.noop),
	),
)

export class CopyInvite extends Command.Service<CopyInvite>()("rooms/CopyInvite", {
	args: { link: Schema.String },
	success: Message,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Clipboard.Clipboard),
			clipboard =>
				({ link }) =>
					clipboard.writeString(link).pipe(
						Effect.as(Message.CopiedInvite({ copied: true })),
						Effect.catchTag("ClipboardError", () =>
							Effect.succeed(Message.CopiedInvite({ copied: false })),
						),
					),
		),
	)
}

/**
 * Focuses the first element matching `selector` once the view that holds it
 * has rendered. The selector names an id the view writes, so focus follows
 * the displayed controls rather than a ref threaded through every view.
 */
export const FocusOnline = Command.make(
	"FocusOnline",
	{ args: { selector: Schema.String } },
	({ selector }) =>
		Effect.sync(() => {
			const target = document.querySelector(selector)

			if (target instanceof HTMLElement) target.focus({ preventScroll: true })
		}).pipe(Effect.as(Component.noop)),
)

/** The Layers the online Commands run with, given the platform's HttpClient, Clipboard and WebSocket. */
export const onlineCommands = Layer.mergeAll(
	CreateRoom.layer,
	ClaimSeat.layer,
	SendFrame.layer,
	CopyInvite.layer,
).pipe(Layer.provideMerge(RoomSocket.layer))

export type OnlineCommand =
	| ReturnType<typeof CreateRoom.make>
	| ReturnType<typeof ClaimSeat.make>
	| ReturnType<typeof SendFrame.make>
	| ReturnType<typeof AwaitReply.make>
	| ReturnType<typeof ConfirmStable.make>
	| ReturnType<typeof WaitToReconnect.make>
	| ReturnType<typeof CopyInvite.make>
	// ReloadRoom, ReplaceUrl and FocusOnline report nothing, so they share this type.
	| ReturnType<typeof FocusOnline.make>

/** The next Model and the Commands it starts. The root component runs these. */
type Return = { readonly model: OnlineModel; readonly commands: ReadonlyArray<OnlineCommand> }

const refusalText = (reason: string) =>
	Match.value(reason).pipe(
		Match.when("no-room", () => "This room does not exist. Check the invite link."),
		Match.when("started", () => "This game has started, so its seats are closed."),
		Match.when("seat-taken", () => "Every seat in this room is taken."),
		Match.when("room-unavailable", () => "This room is unavailable right now. Try again later."),
		Match.when("forbidden-origin", () => "The room refused this page's origin."),
		Match.when("network", () => "Could not reach the server. Check your connection and try again."),
		Match.when(
			"unexpected-response",
			() => "The server sent a reply this page cannot read. Reload the page and try again.",
		),
		Match.when(
			"client-error",
			() => "This page hit an error sending the request. Reload and try again.",
		),
		Match.when(
			"ambiguous-seat",
			() =>
				"This browser carries seat cookies for two seats in this room. Clear this site's cookies, then join again.",
		),
		Match.orElse(reason => `The room refused the request (${reason}).`),
	)

const rejectionText = (reason: Rejection) =>
	Match.value(reason).pipe(
		Match.discriminatorsExhaustive("kind")({
			setup: ({ reason }) =>
				`The room rejected that placement: ${reason.kind}. Choose a current target.`,
			turn: ({ reason }) =>
				`The room rejected that action: ${reason.kind}. Choose a current action.`,
			"wrong-seat": () => "The room rejected that action: it belongs to another seat.",
			"not-host": () => "Only seat A, the host, can do that.",
			"not-removable": () => "Only another player's taken seat can be removed.",
			roster: () => "The game needs seats A to C or A to D claimed before it can start.",
			"wrong-phase": () => "The room rejected that action: the game has moved on.",
			malformed: () => "The room could not read that message.",
			"too-large": () => "That message was too large for the room.",
			"room-unavailable": () => "This room is unavailable right now. Try again later.",
			absent: () => "A bot is playing your seat. Join again to take it back.",
		}),
	)

/**
 * Opens a socket under a new epoch. `join` marks it as the player's own join,
 * so it may take back a seat the bot is playing; a reconnect on its own never is.
 */
const connect = (model: OnlineModel, attempt: number, join = false): OnlineModel => ({
	...model,
	epoch: model.epoch + 1,
	joining: join ? Option.some(model.epoch + 1) : Option.none(),
	connection: { kind: "connecting", epoch: model.epoch + 1, attempt, seated: true },
})

/**
 * The notice for a socket that dropped. An action still awaiting its reply is
 * abandoned, never resent; the notice says so beside the lost connection.
 */
const lostText = (model: OnlineModel) =>
	Option.isSome(model.pending)
		? "Connection lost. Reconnecting. Your last action got no reply and will not be resent; the board will show whether it applied."
		: "Connection lost. Reconnecting."

/** Drops the socket and retries after a backoff. A pending action is abandoned, never resent. */
const wait = (model: OnlineModel, attempt: number, notice: string): Return => ({
	model: {
		...model,
		connection: { kind: "waiting", epoch: model.epoch, attempt },
		pending: Option.none(),
		notice: Option.some(notice),
	},
	commands: [WaitToReconnect.make({ epoch: model.epoch, attempt })],
})

/** The retry notice for a socket that failed before opening. */
const unreachable = (attempt: number) =>
	attempt >= joinOfferAttempts
		? `Could not connect (attempt ${attempt}). The server may be down, or this browser's seat cookie is gone. Keep waiting, or join again to take an open seat.`
		: `Could not reach the room. Retrying (attempt ${attempt}).`

const failedAttempts = (connection: Connection) =>
	connection.kind === "open" || connection.kind === "waiting" || connection.kind === "connecting"
		? connection.attempt
		: 0

/** Whether the banner offers to join again: the seat may be gone, or the room never accepted it. */
export const offersJoin = (model: OnlineModel) =>
	Option.isSome(model.code) &&
	(isInactive(model.connection) ||
		(model.connection.kind === "stopped" &&
			(model.connection.reason === "seat-unknown" ||
				model.connection.reason === "socket-refused")) ||
		(model.connection.kind === "waiting" && model.connection.attempt >= joinOfferAttempts) ||
		Option.contains(refusedControl(model.connection), "join"))

/** Whether the banner offers Reconnect now: the tab is not connected and retrying may help. */
export const offersReconnect = (connection: Connection) =>
	connection.kind === "waiting" ||
	connection.kind === "unavailable" ||
	(connection.kind === "stopped" &&
		(connection.reason === "seat-unknown" || connection.reason === "socket-refused")) ||
	Option.contains(refusedControl(connection), "join")

const send = (model: OnlineModel, message: (id: number) => ClientMessage): Return => {
	const id = model.nextId

	return {
		model: { ...model, nextId: id + 1, pending: Option.some(id), placementError: Option.none() },
		commands: [SendFrame.make({ message: message(id) }), AwaitReply.make({ id })],
	}
}

const error = (model: OnlineModel, text: string): Return => ({
	model: { ...model, placementError: Option.some(text) },
	commands: [],
})

/** Shown when an action is attempted with no open socket. It clears once a socket opens. */
export const notConnectedText = "Not connected to the room. Wait for the connection to return."

/** Shown when the socket refused an action outright, so the room never saw it. */
export const notSentText = "Not connected to the room. Your action was not sent."

const submit = (model: OnlineModel, attempt: SetupAttempt | TurnAttempt): Return => {
	if (model.connection.kind !== "open") return error(model, notConnectedText)

	if (Option.isSome(model.pending))
		return error(model, "Waiting for the room to answer your last action.")

	return send(model, id => ({ kind: "submit", id, attempt }))
}

const tokensEqual = Schema.toEquivalence(TurnToken)

const ownToken = (view: PlayerView) => ({
	generation: view.generation,
	revision: view.revision,
	seat: view.own.id,
})

/** A development draft applies only to the active seat's own current view. */
const developmentContext = (model: OnlineModel, expected: TurnToken) =>
	Option.exists(
		heldPlayer(model),
		view =>
			view.phase.kind !== "terminal" &&
			view.phase.seat === view.own.id &&
			tokensEqual(ownToken(view), expected),
	)

/** A trade draft applies only when this seat's own view offers that context. */
const tradeContext = (model: OnlineModel, context: TradeContext) =>
	Option.exists(heldPlayer(model), view => {
		const turn = view.turn

		if (context.expected.seat !== view.own.id) return false

		return context.kind === "proposal"
			? (turn.kind === "actions" || turn.kind === "proposing") &&
					Array.some(
						turn.proposals,
						proposed =>
							tokensEqual(proposed.expected, context.expected) && proposed.to === context.to,
					)
			: turn.kind === "responding" &&
					Option.isSome(turn.counter) &&
					tokensEqual(turn.counter.value, context.expected) &&
					view.phase.kind === "actions" &&
					Option.exists(view.phase.offer, offer => offer.from === context.to)
	})

const blankFields = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

const seatList = (seats: ReadonlyArray<{ readonly id: SeatId; readonly claimed: boolean }>) =>
	Array.join(
		Array.map(
			Array.filter(seats, seat => seat.claimed),
			seat => seat.id,
		),
		", ",
	)

/** The dice a view shows and the seat that rolled them: the active seat, after its roll. */
const rollOf = ({ phase }: PlayerView) =>
	phase.kind === "actions" || phase.kind === "discarding"
		? Option.some({ seat: phase.seat, dice: phase.dice })
		: (phase.kind === "moving-robber" || phase.kind === "choosing-victim") &&
			  phase.timing.kind === "after-roll"
			? Option.some({ seat: phase.seat, dice: phase.timing.dice })
			: Option.none()

type PlayView = Exclude<RoomView, { kind: "lobby" }>

const piecesOf = (view: PlayView) =>
	view.kind === "placing"
		? {
				roads: view.view.roads,
				buildings: Array.map(view.view.settlements, piece => ({ ...piece, kind: "settlement" })),
			}
		: { roads: view.view.roads, buildings: view.view.buildings }

const playView = (view: Option.Option<RoomView>) =>
	Option.filter(view, (view): view is PlayView => view.kind !== "lobby")

const playerOf = (view: Option.Option<RoomView>) =>
	Option.flatMap(view, view => (view.kind === "playing" ? Option.some(view.view) : Option.none()))

const offerOf = (view: PlayerView) =>
	view.phase.kind === "actions" ? view.phase.offer : Option.none<TradeOffer>()

const offerEqual = Schema.toEquivalence(TradeOffer)

/** Offers are public: a new or changed offer is logged with its terms, and a closed one by who closed it. */
const offerLines = (
	old: Option.Option<TradeOffer>,
	next: Option.Option<TradeOffer>,
	action: Option.Option<LastAction>,
	absent: ReadonlyArray<SeatId>,
) =>
	Option.match(next, {
		onNone: () =>
			Option.match(old, {
				onNone: () => [],
				onSome: ({ from, to, terms }) => [
					Option.match(
						Option.filter(action, ({ kind }) => kind === "accept-trade" || kind === "close-trade"),
						{
							onNone: () => "The trade offer closed.",
							onSome: ({ seat, kind, auto }) =>
								kind === "accept-trade"
									? `Seat ${seat} accepted seat ${from} to seat ${to}: ${formatTerms(terms)}. Both payments transferred. Bank unchanged.`
									: auto && seat === from
										? `The offer from seat ${from} to seat ${to} expired: ${formatTerms(terms)}. No cards moved.`
										: auto && seat === to && absent.includes(seat)
											? `The bot declined for absent seat ${seat} the offer from seat ${from}: ${formatTerms(terms)}. No cards moved.`
											: `Seat ${seat} closed seat ${from} to seat ${to}: ${formatTerms(terms)}. No cards moved.`,
						},
					),
				],
			}),
		onSome: offer =>
			Option.exists(old, previous => offerEqual(previous, offer))
				? []
				: [`Seat ${offer.from} offered seat ${offer.to} ${formatTerms(offer.terms)}.`],
	})

const handCounts = (view: PlayerView) =>
	Array.map(view.seats, seat => ({ id: seat.id, count: seat.handCount }))

/** Discards and thefts are public as counts: who lost cards, how many, and who stole. */
const countLines = (old: PlayerView, next: PlayerView) => {
	const before = handCounts(old)

	const changes = Array.filterMap(handCounts(next), seat =>
		Option.match(
			Array.findFirst(before, previous => previous.id === seat.id),
			{
				onNone: () => Result.failVoid,
				onSome: previous =>
					previous.count === seat.count
						? Result.failVoid
						: Result.succeed({ id: seat.id, delta: seat.count - previous.count }),
			},
		),
	)

	if (old.phase.kind === "discarding")
		return Array.map(
			Array.filter(changes, change => change.delta < 0),
			change => `Seat ${change.id} discarded ${-change.delta} cards.`,
		)

	if (old.phase.kind === "choosing-victim" && next.phase.kind !== "choosing-victim") {
		const thief = old.phase.seat

		return Option.match(
			Array.findFirst(changes, change => change.delta === -1),
			{
				onNone: () => [`Seat ${thief} stole nothing.`],
				onSome: victim => [`Seat ${thief} stole 1 card from seat ${victim.id}.`],
			},
		)
	}

	return []
}

/**
 * Lines for the action that produced `next`. A purchase never names its card.
 * An exchange reads its counts from the public bank.
 */
const actionLines = (old: PlayerView, next: PlayerView, { seat, kind }: LastAction) => {
	if (kind === "buy-development") return [`Seat ${seat} bought a development card.`]

	if (
		kind === "play-knight" ||
		kind === "play-road-building" ||
		kind === "play-monopoly" ||
		kind === "play-year-of-plenty"
	)
		return [`Seat ${seat} played ${Str.slice(5)(kind)}.`]

	if (kind !== "maritime") return []

	return Option.toArray(
		Option.map(
			Option.all([
				Array.findFirst(Resource.literals, resource => next.bank[resource] > old.bank[resource]),
				Array.findFirst(Resource.literals, resource => next.bank[resource] < old.bank[resource]),
			]),
			([give, receive]) =>
				`Seat ${seat} traded ${next.bank[give] - old.bank[give]} ${give} for 1 ${receive}.`,
		),
	)
}

/**
 * A move the room made for a seat: its clock ran out, or the seat is absent
 * and the bot plays it. A cancelled offer has its own line.
 */
const roomMoveLines = (action: Option.Option<LastAction>, absent: ReadonlyArray<SeatId>) =>
	Option.toArray(
		Option.map(
			Option.filter(action, ({ auto, kind }) => auto && kind !== "close-trade"),
			({ seat, kind }) =>
				absent.includes(seat)
					? `The bot played ${kind} for absent seat ${seat}.`
					: `Seat ${seat}'s clock ran out; the room played ${kind} for it.`,
		),
	)

/** Seats that went absent or joined again since the held view. */
const absenceLines = ({
	before,
	after,
}: {
	readonly before: ReadonlyArray<SeatId>
	readonly after: ReadonlyArray<SeatId>
}) => [
	...Array.map(
		Array.filter(after, seat => !before.includes(seat)),
		seat => `Seat ${seat} ran out of time and is away. A bot plays it until it joins again.`,
	),
	...Array.map(
		Array.filter(before, seat => !after.includes(seat)),
		seat => `Seat ${seat} joined again.`,
	),
]

const turnLines = (
	old: PlayerView,
	next: PlayerView,
	action: Option.Option<LastAction>,
	absent: ReadonlyArray<SeatId>,
) => [
	...roomMoveLines(action, absent),
	...Option.match(action, { onNone: () => [], onSome: action => actionLines(old, next, action) }),
	...countLines(old, next),
	...Option.toArray(
		Option.flatMap(rollOf(next), ({ seat, dice }) =>
			// The roll is new when the held view still awaited a roll, or showed another seat's turn:
			// a tab catching up over skipped views names the seat that rolled, not the one that was due.
			old.phase.kind === "awaiting-roll" ||
			(old.phase.kind !== "terminal" && old.phase.seat !== seat)
				? Option.some(`Seat ${seat} rolled ${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}.`)
				: Option.none(),
		),
	),
	...offerLines(offerOf(old), offerOf(next), action, absent),
	...(old.robber !== next.robber ? [`The robber moved to ${next.robber}.`] : []),
	...(old.phase.kind !== "awaiting-roll" &&
	old.phase.kind !== "terminal" &&
	next.phase.kind === "awaiting-roll" &&
	old.phase.seat !== next.phase.seat
		? [`Seat ${old.phase.seat} ended turn. Seat ${next.phase.seat} to roll.`]
		: []),
	...Option.toArray(
		Option.map(
			Option.filter(next.winner, () => Option.isNone(old.winner)),
			winner => `Seat ${winner.seat} wins with ${winner.total} points.`,
		),
	),
]

/**
 * Public log lines for the change between two views of the same room. `action`
 * is the room's last accepted action, given only when `after` is exactly one
 * room version newer than `before`, so it describes that change.
 */
export const describeChange = ({
	before,
	after,
	action,
	absent,
}: {
	readonly before: Option.Option<RoomView>
	readonly after: RoomView
	readonly action: Option.Option<LastAction>
	/** The seats absent in the room's frame for `after`. */
	readonly absent: ReadonlyArray<SeatId>
}): ReadonlyArray<string> => {
	const wasLobby = Option.exists(before, view => view.kind === "lobby")

	if (after.kind === "lobby")
		return Option.exists(
			before,
			view => view.kind === "lobby" && seatList(view.seats) === seatList(after.seats),
		)
			? []
			: [`Seats claimed: ${seatList(after.seats)}.`]

	const was = Option.match(playView(before), {
		onNone: () => ({ roads: [], buildings: [] }),
		onSome: piecesOf,
	})

	const now = piecesOf(after)

	return [
		...(wasLobby ? ["The game started. Initial placement begins with seat A."] : []),
		...Array.map(
			Array.filter(
				now.buildings,
				piece =>
					!Array.some(was.buildings, old => old.vertex === piece.vertex && old.kind === piece.kind),
			),
			piece => `Seat ${piece.seat} placed a ${piece.kind} at ${piece.vertex}.`,
		),
		...Array.map(
			Array.filter(now.roads, piece => !Array.some(was.roads, old => old.edge === piece.edge)),
			piece => `Seat ${piece.seat} placed a road at ${piece.edge}.`,
		),
		...(Option.exists(before, view => view.kind === "placing") && after.kind === "playing"
			? ["Initial placement complete."]
			: []),
		...Option.match(Option.all([playerOf(before), playerOf(Option.some(after))]), {
			onNone: () => [],
			onSome: ([old, next]) => turnLines(old, next, action, absent),
		}),
	]
}

/** Whether the game waits on this seat: it must place, roll, act, discard, move the robber, steal, or answer an offer. */
const mustAct = (view: RoomView) =>
	view.kind === "placing"
		? view.view.progress.kind === "settlement" || view.view.progress.kind === "road"
		: view.kind === "playing" &&
			view.view.turn.kind !== "none" &&
			view.view.turn.kind !== "unavailable" &&
			view.view.turn.kind !== "proposing" &&
			view.view.turn.kind !== "offering"

const focusFor = (view: RoomView) => {
	if (view.kind === "lobby") return "#online-status"

	if (view.kind === "placing")
		return view.view.progress.kind === "waiting" ? "#setup-status" : "#placement-target"

	switch (view.view.turn.kind) {
		case "actions":
			return "#maritime-pair"
		case "responding":
			return "#trade-close-recipient"
		case "awaiting-roll":
			return "#roll"
		case "discarding":
			return "#discard-brick"
		case "free-roads":
		case "moving-robber":
			return "#placement-target"
		case "choosing-victim":
			return "#victim-0"
		default:
			return "#turn-status"
	}
}

/** Replaces the held view and drops drafts captured from the one it replaces. */
const receive = (model: OnlineModel, frame: View): Return => {
	const viewer = frame.view.viewer

	// A view for another seat is never shown. The socket is dropped and the player decides.
	if (Option.isSome(model.seat) && model.seat.value !== viewer)
		return {
			model: {
				...model,
				connection: { kind: "stopped", reason: "seat-mismatch" },
				pending: Option.none(),
				notice: Option.some(
					`The room sent a view for seat ${viewer}, but this browser holds seat ${model.seat.value}. It was not shown. Reload the room to start over.`,
				),
			},
			commands: [],
		}

	if (!isNewer({ held: model.held, incoming: frame }))
		// The room rearms clocks without a new version when it reloads an older room, retries a move
		// it could not make, or a seat joins again; the held view keeps its state and takes the new
		// clocks and absent seats.
		return Option.exists(
			model.held,
			held => !isNewer({ held: Option.some(frame), incoming: held }) && !sameStatus(held, frame),
		)
			? {
					model: {
						...model,
						held: Option.map(model.held, held => ({
							...held,
							clocks: frame.clocks,
							absent: frame.absent,
						})),
						log: [
							...model.log,
							...absenceLines({
								before: Option.match(model.held, { onNone: () => [], onSome: held => held.absent }),
								after: frame.absent,
							}),
						].slice(-10),
					},
					commands: [],
				}
			: { model, commands: [] }
	const before = Option.map(model.held, held => held.view)
	const turn = frame.view.kind === "playing" ? Option.some(frame.view.view.turn) : Option.none()

	const action =
		frame.view.kind === "playing" &&
		Option.exists(model.held, held => held.version + 1 === frame.version)
			? frame.view.action
			: Option.none()

	// A pushed view takes focus only when it hands this seat a decision its held view did not.
	// While this tab's own action awaits its answer, `Accepted` moves focus instead.
	const decided =
		Option.isNone(model.pending) &&
		Option.exists(before, view => !mustAct(view)) &&
		mustAct(frame.view)

	return {
		model: {
			...model,
			seat: Option.some(viewer),
			held: Option.some(frame),
			developmentChoice: Option.none(),
			tradeDraft: Option.none(),
			selectedMaritime: Option.none(),
			selectedAttempt: Option.none(),
			placementError: Option.none(),
			// Another seat's discard leaves this seat's discard token unchanged, so its draft stays.
			discardDraft: Option.flatMap(turn, turn =>
				turn.kind === "discarding"
					? Option.some(
							Option.getOrElse(
								Option.filter(model.discardDraft, draft =>
									tokensEqual(draft.expected, turn.expected),
								),
								() => ({ expected: turn.expected, fields: blankFields }),
							),
						)
					: Option.none(),
			),
			log: [
				...model.log,
				...(Option.isNone(before) && frame.view.kind !== "lobby"
					? // A first view after a load is adopted as it stands; diffing it against an empty
						// board would list every piece already placed as if it had just been placed.
						[`Rejoined the room as seat ${viewer}.`]
					: [
							...absenceLines({
								before: Option.match(model.held, { onNone: () => [], onSome: held => held.absent }),
								after: frame.absent,
							}),
							...describeChange({ before, after: frame.view, action, absent: frame.absent }),
						]),
			].slice(-10),
		},
		commands: decided ? [FocusOnline.make({ selector: focusFor(frame.view) })] : [],
	}
}

const clocksEqual = Schema.toEquivalence(View.fields.clocks)

const absentEqual = Schema.toEquivalence(View.fields.absent)

/** The public room status a view carries beside its game state: the clocks and the absent seats. */
const sameStatus = (held: View, frame: View) =>
	clocksEqual(held.clocks, frame.clocks) && absentEqual(held.absent, frame.absent)

/** True while a held clock is counting down, so the countdown needs ticks. */
export const isCounting = (model: OnlineModel) =>
	Option.exists(model.held, ({ clocks }) =>
		Array.some(clocks, clock => clock.timer.kind === "running"),
	)

const reply = (model: OnlineModel, id: Option.Option<number>) =>
	Option.isSome(id) && Option.exists(model.pending, pending => pending === id.value)

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
/** One handler per message, so each branch is checked against `Return`. */
type Handlers = {
	readonly [Tag in Message["_tag"]]: (message: Extract<Message, { readonly _tag: Tag }>) => Return
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- the root component's update calls it with its Model and message.
export const updateOnline = (model: OnlineModel, message: Message): Return => {
	const handlers: Handlers = {
		ClickedCreateRoom: () =>
			Option.isSome(model.code) || model.request.kind !== "none"
				? { model, commands: [] }
				: {
						model: { ...model, request: { kind: "creating" }, notice: Option.none() },
						commands: [CreateRoom.make({ origin: model.origin })],
					},
		CreatedRoom: ({ code }) =>
			model.request.kind !== "creating"
				? { model, commands: [] }
				: {
						model: connect(
							{
								...model,
								code: Option.some(code),
								seat: Option.some(host),
								request: { kind: "none" },
							},
							0,
						),
						commands: [ReplaceUrl.make({ url: `/r/${code}` })],
					},
		FailedCreateRoom: ({ reason }) =>
			model.request.kind !== "creating"
				? { model, commands: [] }
				: {
						model: {
							...model,
							request: { kind: "none" },
							notice: Option.some(`Could not create a room. ${refusalText(reason)}`),
						},
						commands: [],
					},
		ClickedJoin: () =>
			// A seat disconnected for inactivity still holds its cookie: opening a socket takes it back.
			isInactive(model.connection) && model.request.kind === "none"
				? { model: connect({ ...model, notice: Option.none() }, 0, true), commands: [] }
				: Option.isNone(model.code) ||
					  model.request.kind !== "none" ||
					  (model.connection.kind !== "idle" && !offersJoin(model))
					? { model, commands: [] }
					: {
							// Retrying stops while the claim is in flight, so only one request runs. A tab that
							// was seated stays stopped, so a failed claim still shows Reconnect and Join again.
							model: {
								...model,
								connection:
									model.connection.kind === "idle"
										? model.connection
										: { kind: "stopped", reason: "seat-unknown" },
								request: { kind: "claiming" },
								notice: Option.none(),
							},
							// The room assigns the lowest free seat; the named seat is a placeholder.
							commands: [
								ClaimSeat.make({ origin: model.origin, code: model.code.value, seat: "B" }),
							],
						},
		ClaimedSeat: ({ seat }) => {
			if (model.request.kind === "probing" && Option.contains(model.seat, seat))
				// The room still maps this browser's cookie to its seat, so the socket is refused for
				// another reason. Keep retrying; after {@link probeAfter} more failures, stop.
				return wait(
					{ ...model, request: { kind: "none" }, refusals: { unopened: 0, confirmed: true } },
					failedAttempts(model.connection),
					`The room still holds seat ${seat} for this browser but did not open its connection. Retrying (attempt ${failedAttempts(model.connection)}).`,
				)

			if (model.request.kind !== "claiming" && model.request.kind !== "probing")
				return { model, commands: [] }

			return {
				model: connect(
					{
						...model,
						request: { kind: "none" },
						seat: Option.some(seat),
						// A view held for a seat this browser lost no longer applies.
						held: Option.filter(model.held, frame => frame.view.viewer === seat),
						refusals: noRefusals,
						// Only a lobby claim can hand a browser a seat it did not hold; say so.
						notice:
							model.request.kind === "probing"
								? Option.some(
										`The room no longer knew this browser's seat, so it gave this browser seat ${seat}.`,
									)
								: model.notice,
					},
					0,
					// Join again carries the marker; a probe the tab sent on its own does not.
					model.request.kind === "claiming",
				),
				commands: [],
			}
		},
		RefusedClaim: ({ reason }) => {
			if (model.request.kind === "claiming")
				return {
					model: {
						...model,
						request: { kind: "none" },
						notice: Option.some(refusalText(reason)),
					},
					commands: [],
				}

			if (model.request.kind !== "probing") return { model, commands: [] }
			const settled: OnlineModel = { ...model, request: { kind: "none" }, refusals: noRefusals }

			if (reason === "room-unavailable")
				return {
					model: {
						...settled,
						connection: { kind: "unavailable" },
						notice: Option.some(refusalText(reason)),
					},
					commands: [],
				}

			if (Option.isSome(refusalControl(reason)))
				return {
					model: {
						...settled,
						connection: { kind: "refused", refusal: reason },
						notice: Option.some(refusalText(reason)),
					},
					commands: [],
				}

			// The probe did not reach the room either: keep retrying, and probe again later.
			const attempt = failedAttempts(model.connection)

			return wait(
				{ ...settled, refusals: { unopened: 0, confirmed: model.refusals.confirmed } },
				attempt,
				unreachable(attempt),
			)
		},
		ClickedStart: () => {
			if (
				Option.isSome(model.pending) ||
				model.connection.kind !== "open" ||
				!Option.exists(
					model.held,
					frame => frame.view.kind === "lobby" && frame.view.viewer === host,
				)
			)
				return { model, commands: [] }

			return send({ ...model, notice: Option.none() }, id => ({ kind: "start", id }))
		},
		ClickedRemove: ({ seat }) => {
			if (
				Option.isSome(model.pending) ||
				model.connection.kind !== "open" ||
				seat === host ||
				!Option.exists(
					model.held,
					frame =>
						frame.view.kind === "lobby" &&
						frame.view.viewer === host &&
						Array.some(frame.view.seats, shown => shown.id === seat && shown.claimed),
				)
			)
				return { model, commands: [] }

			return send({ ...model, notice: Option.none() }, id => ({ kind: "remove", id, seat }))
		},
		ClickedReconnect: () =>
			// Reconnecting cannot change the seat a cookie maps to, and must not race a claim.
			model.request.kind === "none" && offersReconnect(model.connection)
				? {
						model: connect(
							{ ...model, notice: Option.none(), refusals: noRefusals },
							failedAttempts(model.connection),
						),
						commands: [],
					}
				: { model, commands: [] },
		ClickedReloadRoom: () =>
			Option.match(model.code, {
				onNone: () => ({ model, commands: [] }),
				onSome: code => ({
					model,
					commands: [ReloadRoom.make({ href: `${model.origin}/r/${code}` })],
				}),
			}),
		ClickedCopyInvite: () =>
			Option.match(inviteLink(model), {
				onNone: () => ({ model, commands: [] }),
				onSome: link => ({ model, commands: [CopyInvite.make({ link })] }),
			}),
		CopiedInvite: ({ copied }) =>
			// A copy that finishes after the host removed this player must not hide why they left.
			model.connection.kind === "stopped" && model.connection.reason === "removed"
				? { model, commands: [] }
				: {
						model: {
							...model,
							notice: Option.some(
								copied ? "Invite link copied." : "Copy failed. Select the link and copy it.",
							),
						},
						commands: [],
					},
		OpenedSocket: ({ epoch }) =>
			model.connection.kind !== "connecting" || model.connection.epoch !== epoch
				? { model, commands: [] }
				: {
						model: {
							...model,
							connection: { kind: "open", epoch, attempt: model.connection.attempt },
							refusals: noRefusals,
							// The not-connected hint no longer holds; any other error stays until the next view.
							placementError: Option.filter(
								model.placementError,
								text => text !== notConnectedText,
							),
							// A first connection says nothing new, so it keeps the notice it found: after a
							// probe gave this browser another seat, that explanation stays on screen.
							notice:
								model.connection.attempt > 0 || Option.isSome(model.held)
									? Option.some("Connected to the room.")
									: model.notice,
						},
						commands: [ConfirmStable.make({ epoch })],
					},
		HeldConnection: ({ epoch }) =>
			model.connection.kind !== "open" || model.connection.epoch !== epoch
				? { model, commands: [] }
				: { model: { ...model, connection: { kind: "open", epoch, attempt: 0 } }, commands: [] },
		FailedSocket: ({ epoch }) => {
			// A model restored while open (a hot reload) re-acquires its socket; a failure there is a drop.
			if (model.connection.kind === "open" && model.connection.epoch === epoch)
				return wait(model, model.connection.attempt + 1, lostText(model))

			if (model.connection.kind !== "connecting" || model.connection.epoch !== epoch)
				return { model, commands: [] }

			// A first connection without a seat cookie for this room fails; this browser must join.
			if (!model.connection.seated && Option.isNone(model.held))
				return { model: { ...model, connection: { kind: "idle" } }, commands: [] }

			const attempt = model.connection.attempt + 1
			const unopened = model.refusals.unopened + 1
			const counted: OnlineModel = { ...model, refusals: { ...model.refusals, unopened } }

			if (unopened < probeAfter) return wait(counted, attempt, unreachable(attempt))

			// A claim already returned this browser's seat, and the socket still fails: stop.
			if (model.refusals.confirmed)
				return {
					model: {
						...counted,
						connection: { kind: "stopped", reason: "socket-refused" },
						pending: Option.none(),
						notice: Option.some(
							`The room refuses this browser's connection, although it still holds seat ${Option.getOrElse(model.seat, () => "?")} for it. Reconnect to try again, or join again.`,
						),
					},
					commands: [],
				}

			// The browser cannot read why an upgrade failed. One claim asks the room: with this
			// browser's cookie it returns the held seat and sets no new one. A tab that holds no
			// seat, or has a request in flight, does not probe. Neither does a tab in the lobby:
			// there a claim whose cookie matches nothing takes a fresh seat, which would quietly
			// re-seat a player the host removed while their socket was down. Once the game has
			// started, a claim can only return a held seat or be refused.
			if (
				Option.isNone(model.seat) ||
				Option.isNone(model.code) ||
				model.request.kind !== "none" ||
				Option.isSome(model.pending) ||
				!Option.exists(model.held, frame => frame.view.kind !== "lobby")
			)
				return wait(counted, attempt, unreachable(attempt))

			return {
				model: {
					...counted,
					connection: { kind: "waiting", epoch: model.epoch, attempt },
					request: { kind: "probing" },
					notice: Option.some(
						`Could not connect (attempt ${attempt}). Checking this browser's seat with the room.`,
					),
				},
				commands: [
					ClaimSeat.make({ origin: model.origin, code: model.code.value, seat: model.seat.value }),
				],
			}
		},
		ClosedSocket: ({ epoch, code, reason }) => {
			if (model.connection.kind !== "open" || model.connection.epoch !== epoch)
				return { model, commands: [] }

			// The host removed this seat. Nothing retries, probes, or rejoins: a claim would seat
			// this browser again behind the host's back. Only the invite link brings it back.
			if (code === removedClose.code)
				return {
					model: {
						...model,
						connection: { kind: "stopped", reason: "removed" },
						seat: Option.none(),
						held: Option.none(),
						pending: Option.none(),
						placementError: Option.none(),
						notice: Option.some(
							Option.isSome(model.pending)
								? `${removedText} Your last action was not applied.`
								: removedText,
						),
					},
					commands: [],
				}

			// The seat's turn clock ran out and a bot plays it. Nothing retries or probes: the
			// player takes the seat back with Join again. The held clocks no longer apply.
			if (code === inactiveClose.code)
				return {
					model: {
						...model,
						connection: { kind: "stopped", reason: "inactive" },
						held: Option.map(model.held, held => ({ ...held, clocks: [] })),
						pending: Option.none(),
						placementError: Option.none(),
						notice: Option.some(
							Option.isSome(model.pending)
								? `${inactiveText} Your last action was not applied.`
								: inactiveText,
						),
					},
					commands: [],
				}

			if (reason === "room-unavailable")
				return {
					model: {
						...model,
						connection: { kind: "unavailable" },
						pending: Option.none(),
						notice: Option.some(refusalText("room-unavailable")),
					},
					commands: [],
				}

			if (code === 1008)
				return {
					model: {
						...model,
						connection: { kind: "stopped", reason: "seat-unknown" },
						pending: Option.none(),
						notice: Option.some(
							"The room no longer recognises this browser's seat. Reconnect to try again, or join to take an open seat.",
						),
					},
					commands: [],
				}

			return wait(model, model.connection.attempt + 1, lostText(model))
		},
		ElapsedReconnectDelay: ({ epoch }) =>
			model.connection.kind !== "waiting" ||
			model.connection.epoch !== epoch ||
			model.request.kind !== "none"
				? { model, commands: [] }
				: { model: connect(model, model.connection.attempt), commands: [] },
		ReceivedFrame: ({ epoch, message }) => {
			if (model.connection.kind !== "open" || model.connection.epoch !== epoch)
				return { model, commands: [] }

			switch (message.kind) {
				case "view":
					return receive(model, message)
				case "accepted":
					return !reply(model, Option.some(message.id))
						? { model, commands: [] }
						: {
								model: { ...model, pending: Option.none() },
								commands: Option.toArray(
									Option.map(model.held, frame =>
										FocusOnline.make({ selector: focusFor(frame.view) }),
									),
								),
							}
				case "rejected": {
					// A rejection without an id answers the one pending action: the room could not read it.
					const answers = reply(model, message.id) || Option.isNone(message.id)

					const settled: OnlineModel = {
						...model,
						pending: answers ? Option.none() : model.pending,
						placementError: Option.some(rejectionText(message.reason)),
					}

					return {
						model:
							message.reason.kind === "room-unavailable"
								? {
										...settled,
										connection: { kind: "unavailable" },
										notice: Option.some(refusalText("room-unavailable")),
									}
								: settled,
						commands: [],
					}
				}
			}
		},
		ReceivedMalformedFrame: ({ epoch }) =>
			model.connection.kind !== "open" || model.connection.epoch !== epoch
				? { model, commands: [] }
				: error(model, "The room sent a frame this page cannot read. Reload to continue."),
		SentFrame: () => ({ model, commands: [] }),
		FailedSend: ({ id, reason }) => {
			const sendText =
				reason === "encode"
					? "This page could not encode that action, so it was not sent. Reload the page."
					: notSentText

			if (reply(model, Option.some(id)))
				return error({ ...model, pending: Option.none() }, sendText)

			// A drop processed first already abandoned this action; its failed send still proves
			// the room never saw it, so say so. An older action's late failure is not news.
			return id === model.nextId - 1 ? error(model, sendText) : { model, commands: [] }
		},
		TimedOutReply: ({ id }) => {
			if (!reply(model, Option.some(id))) return { model, commands: [] }

			// A socket that stays silent is treated as half-open. The next view decides what applied.
			return model.connection.kind === "open"
				? wait(
						model,
						model.connection.attempt + 1,
						"The room did not answer within 10 seconds. Reconnecting; your last action may not have applied.",
					)
				: { model: { ...model, pending: Option.none() }, commands: [] }
		},
		AttemptedTurn: ({ attempt }) => submit(model, attempt),
		AttemptedPlacement: ({ attempt }) => submit(model, attempt.attempt),
		SubmittedDiscard: ({ draft }) =>
			Result.match(parseDiscard(draft.fields), {
				onFailure: () => error(model, "Enter a whole number for every resource."),
				onSuccess: cards => submit(model, { kind: "discard", expected: draft.expected, cards }),
			}),
		SubmittedTrade: ({ draft }) => {
			if (
				Option.isNone(model.tradeDraft) ||
				!Schema.toEquivalence(TradeContext)(model.tradeDraft.value.context, draft.context) ||
				!tradeContext(model, draft.context)
			)
				return { model, commands: [] }

			return Result.match(parseTrade(draft), {
				onFailure: () => error(model, "Enter whole card counts from 0 to 19 for every resource."),
				onSuccess: terms => submit(model, tradeAttempt({ draft, terms })),
			})
		},
		SubmittedDevelopment: ({ choice }) =>
			!developmentContext(model, choice.expected) ||
			!Option.exists(model.developmentChoice, current =>
				Schema.toEquivalence(PlayDevelopmentAttempt)(current, choice),
			)
				? { model, commands: [] }
				: submit(model, choice),
		ChoseDevelopment: ({ choice }) =>
			!developmentContext(model, choice.expected)
				? { model, commands: [] }
				: {
						model: { ...model, developmentChoice: Option.some(choice) },
						commands: Option.isNone(model.developmentChoice)
							? [FocusOnline.make({ selector: "#development-choice" })]
							: [],
					},
		CancelledDevelopment: ({ expected }) =>
			!developmentContext(model, expected) || Option.isNone(model.developmentChoice)
				? { model, commands: [] }
				: {
						model: { ...model, developmentChoice: Option.none() },
						commands: [
							FocusOnline.make({
								selector: `#development-open-${model.developmentChoice.value.kind}`,
							}),
						],
					},
		OpenedTrade: ({ context }) =>
			!tradeContext(model, context)
				? { model, commands: [] }
				: {
						model: {
							...model,
							tradeDraft: Option.some({ context, give: blankFields, receive: blankFields }),
						},
						commands: [FocusOnline.make({ selector: "#trade-give-lumber" })],
					},
		EditedTrade: ({ context, side, resource, value }) => {
			if (
				!tradeContext(model, context) ||
				Option.isNone(model.tradeDraft) ||
				!Schema.toEquivalence(TradeContext)(model.tradeDraft.value.context, context)
			)
				return { model, commands: [] }
			const draft = model.tradeDraft.value

			return {
				model: {
					...model,
					tradeDraft: Option.some({ ...draft, [side]: { ...draft[side], [resource]: value } }),
				},
				commands: [],
			}
		},
		SelectedMaritime: ({ attempt }) => ({
			model: {
				...model,
				selectedMaritime: Option.filter(attempt, attempt =>
					Option.exists(
						heldPlayer(model),
						view =>
							view.turn.kind === "actions" &&
							Array.some(view.turn.maritime, offered =>
								Schema.toEquivalence(MaritimeAttempt)(attempt, offered),
							),
					),
				),
			},
			commands: [],
		}),
		EditedDiscard: ({ expected, resource, value }) => {
			if (
				!Option.exists(
					heldPlayer(model),
					view => view.turn.kind === "discarding" && tokensEqual(view.turn.expected, expected),
				)
			)
				return { model, commands: [] }

			const fields =
				Option.isSome(model.discardDraft) &&
				tokensEqual(model.discardDraft.value.expected, expected)
					? model.discardDraft.value.fields
					: blankFields

			return {
				model: {
					...model,
					discardDraft: Option.some({ expected, fields: { ...fields, [resource]: value } }),
				},
				commands: [],
			}
		},
		SelectedTarget: ({ attempt }) => ({
			model: { ...model, selectedAttempt: attempt },
			commands: [],
		}),
		SelectedBuildKind: ({ kind }) => ({
			model: { ...model, buildKind: kind, selectedAttempt: Option.none() },
			commands: [],
		}),
		ToggledTopology: ({ isChecked }) => ({
			model: { ...model, isTopologyVisible: isChecked },
			commands: [],
		}),
		FailedBoardRendering: ({ message }) => ({
			model: { ...model, renderError: Option.some(message) },
			commands: [],
		}),
		FinishedBoardAnimation: ({ id }) => ({
			model: {
				...model,
				animationRequests: Array.filter(model.animationRequests, request => request.id !== id),
			},
			commands: [],
		}),
	}

	return Message.match(message, handlers)
}
