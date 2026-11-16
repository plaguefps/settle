// oxlint-disable effecttsgo/unstable-api-usage -- Foldkit's Http layer provides effect/http's HttpClient, and the room client derives from effect/http-api.
import type * as HttpClientError from "effect/http/HttpClientError"
import { Clipboard } from "@effect/platform-browser"
import {
	MaritimeAttempt,
	SeatId,
	type TurnToken,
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
	Schema,
	String as Str,
} from "effect"
import { HttpApiClient } from "effect/http-api"
import { Command, Dom, Http, ManagedResource, Navigation, type Update } from "foldkit"
import { BoardAnimation, BoardAttempt } from "./board-renderer"
import {
	isNewer,
	RoomSocket,
	sendMessage,
	socketUrl,
	type ConnectionRequest,
} from "./connections/room"
import { developmentAttempts } from "./development-view"
import {
	BuildKind,
	choiceOf,
	chosenPlay,
	DevelopmentChoice,
	DevelopmentHandUI,
	DraftFields,
	formatTerms,
	Message,
	parseDiscard,
	parseTrade,
	TradeDraft,
	TradeTarget,
	tradeAttempt,
} from "./message"

const UiFields = {
	developmentEpoch: Schema.Int,
	developmentHand: Schema.Option(DevelopmentHandUI),
	tradeDraft: Schema.Option(TradeDraft),
	selectedMaritime: Schema.Option(MaritimeAttempt),
	discardDraft: Schema.Option(DraftFields),
	/** Which drafts the latest view closed, and why. Shown in the turn status until the next view. */
	draftNotice: Schema.Option(Schema.String),
	animationRequests: Schema.Array(BoardAnimation),
	placementError: Schema.Option(Schema.String),
	selectedAttempt: Schema.Option(BoardAttempt),
	buildKind: BuildKind,
	log: Schema.Array(Schema.String),
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
}

const initialUi = {
	developmentEpoch: 0,
	developmentHand: Option.none(),
	discardDraft: Option.none(),
	draftNotice: Option.none(),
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
	 * opening the invite link again can seat it.
	 */
	Schema.Struct({
		kind: Schema.Literal("stopped"),
		reason: Schema.Literals(["seat-unknown", "seat-mismatch", "socket-refused", "removed"]),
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
		url: socketUrl({ origin: model.origin, code: model.code.value }),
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

/** The room endpoints on the page's own origin, through Foldkit's HttpClient. */
const roomsClient = (origin: string) =>
	Effect.map(HttpApiClient.make(RoomsApi, { baseUrl: origin }), client => client.rooms)

export const CreateRoom = Command.define("CreateRoom", {
	args: { origin: Schema.String },
	messages: [Message.CreatedRoom, Message.FailedCreateRoom],
	execute: ({ origin }) =>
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
			Effect.provide(Http.layer),
		),
})

export const ClaimSeat = Command.define("ClaimSeat", {
	args: { origin: Schema.String, code: RoomCode, seat: SeatId },
	messages: [Message.ClaimedSeat, Message.RefusedClaim],
	execute: ({ origin, code, seat }) =>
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
			Effect.provide(Http.layer),
		),
})

export const SendFrame = Command.define("SendFrame", {
	args: { message: ClientMessage },
	messages: [Message.SentFrame, Message.FailedSend],
	execute: ({ message }) =>
		sendMessage(message).pipe(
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
})

/** Fires once a sent action has waited {@link replyTimeout}; update ignores it if the reply came. */
export const AwaitReply = Command.define("AwaitReply", {
	args: { id: MessageId },
	messages: [Message.TimedOutReply],
	execute: ({ id }) => Effect.sleep(replyTimeout).pipe(Effect.as(Message.TimedOutReply({ id }))),
})

/** Fires once a socket has stayed open for {@link stableAfter}. */
export const ConfirmStable = Command.define("ConfirmStable", {
	args: { epoch: Schema.Int },
	messages: [Message.HeldConnection],
	execute: ({ epoch }) =>
		Effect.sleep(stableAfter).pipe(Effect.as(Message.HeldConnection({ epoch }))),
})

/** Stale timers are harmless: update matches the epoch, so none is interrupted. */
export const WaitToReconnect = Command.define("WaitToReconnect", {
	args: { epoch: Schema.Int, attempt: Schema.Int },
	messages: [Message.ElapsedReconnectDelay],
	execute: ({ epoch, attempt }) =>
		Effect.sleep(reconnectDelay(attempt)).pipe(Effect.as(Message.ElapsedReconnectDelay({ epoch }))),
})

/** Loads the room page again, so the tab starts over exactly as on a fresh visit. */
export const ReloadRoom = Command.define("ReloadRoom", {
	args: { href: Schema.String },
	messages: [Message.CompletedNavigation],
	execute: ({ href }) => Navigation.load(href).pipe(Effect.as(Message.CompletedNavigation())),
})

export const ReplaceUrl = Command.define("ReplaceUrl", {
	args: { url: Schema.String },
	messages: [Message.CompletedNavigation],
	execute: ({ url }) => Navigation.replaceUrl(url).pipe(Effect.as(Message.CompletedNavigation())),
})

export const CopyInvite = Command.define("CopyInvite", {
	args: { link: Schema.String },
	messages: [Message.CopiedInvite],
	execute: ({ link }) =>
		Effect.flatMap(Effect.service(Clipboard.Clipboard), clipboard =>
			clipboard.writeString(link),
		).pipe(
			Effect.as(Message.CopiedInvite({ copied: true })),
			Effect.catchTag("ClipboardError", () =>
				Effect.succeed(Message.CopiedInvite({ copied: false })),
			),
		),
})

export const FocusOnline = Command.define("FocusOnline", {
	args: { selector: Schema.String },
	messages: [Message.CompletedPlacementFocus],
	execute: ({ selector }) =>
		Dom.focus(selector, { preventScroll: true }).pipe(
			Effect.ignore,
			Effect.as(Message.CompletedPlacementFocus()),
		),
})

/** Services online Commands use: the room socket, and the browser clipboard the app provides. */
export type RoomServices = ManagedResource.ServiceOf<typeof RoomSocket> | Clipboard.Clipboard

type Return = Update.Return<OnlineModel, Message, RoomServices>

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
		}),
	)

/** A stale action lost a race; a draft it came from is still open, so it can be sent again. */
const staleText = (model: OnlineModel) =>
	Option.isSome(model.tradeDraft) ||
	Option.isSome(model.discardDraft) ||
	Option.exists(model.developmentHand, hand => Option.isSome(hand.choice))
		? "Another action reached the room first, so yours was not applied. Your draft is kept; check it and send it again."
		: "Another action reached the room first, so yours was not applied. Choose a current action."

const connect = (model: OnlineModel, attempt: number): OnlineModel => ({
	...model,
	epoch: model.epoch + 1,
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
	commands: [WaitToReconnect({ epoch: model.epoch, attempt })],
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
	((model.connection.kind === "stopped" &&
		(model.connection.reason === "seat-unknown" || model.connection.reason === "socket-refused")) ||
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
		commands: [SendFrame({ message: message(id) }), AwaitReply({ id })],
	}
}

const error = (model: OnlineModel, text: string): Return => ({
	model: { ...model, placementError: Option.some(text) },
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

/** The token `view` offers this seat for the trade `target`, while it offers that trade at all. */
export const tradeExpected = ({
	view,
	target,
}: {
	readonly view: PlayerView
	readonly target: TradeTarget
}): Option.Option<TurnToken> => {
	const turn = view.turn

	if (target.kind === "proposal")
		return turn.kind === "actions" || turn.kind === "proposing"
			? Option.map(
					Array.findFirst(turn.proposals, proposed => proposed.to === target.to),
					proposed => proposed.expected,
				)
			: Option.none()

	return turn.kind === "responding" &&
		Option.exists(offerOf(view), offer => offer.from === target.to)
		? turn.counter
		: Option.none()
}

/** Whether this seat's development hand is on screen: its own turn, before the game ends. */
export const developmentShown = (view: PlayerView) =>
	view.phase.kind !== "terminal" && view.phase.seat === view.own.id

const sameTarget = (draft: TradeTarget, target: TradeTarget) =>
	draft.kind === target.kind && draft.to === target.to

const blankFields = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

const seatList = (seats: ReadonlyArray<{ readonly id: SeatId; readonly claimed: boolean }>) =>
	Array.join(
		Array.map(
			Array.filter(seats, seat => seat.claimed),
			seat => seat.id,
		),
		", ",
	)

const diceOf = (view: PlayerView) =>
	view.phase.kind === "actions" || view.phase.kind === "discarding"
		? Option.some(view.phase.dice)
		: (view.phase.kind === "moving-robber" || view.phase.kind === "choosing-victim") &&
			  view.phase.timing.kind === "after-roll"
			? Option.some(view.phase.timing.dice)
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
							onSome: ({ seat, kind }) =>
								kind === "accept-trade"
									? `Seat ${seat} accepted seat ${from} to seat ${to}: ${formatTerms(terms)}. Both payments transferred. Bank unchanged.`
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
 * Lines for the action that produced `next`. A purchase never names its card;
 * the buyer is pointed at its own hand. An exchange reads its
 * counts from the public bank.
 */
const actionLines = (old: PlayerView, next: PlayerView, { seat, kind }: LastAction) => {
	if (kind === "buy-development")
		return [
			seat === next.own.id
				? `Seat ${seat} bought a development card. Reveal your hand to inspect it.`
				: `Seat ${seat} bought a development card.`,
		]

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

const turnLines = (old: PlayerView, next: PlayerView, action: Option.Option<LastAction>) => [
	...Option.match(action, { onNone: () => [], onSome: action => actionLines(old, next, action) }),
	...countLines(old, next),
	...Option.toArray(
		Option.flatMap(
			old.phase.kind === "awaiting-roll" ? Option.some(old.phase.seat) : Option.none(),
			seat =>
				Option.map(
					diceOf(next),
					dice => `Seat ${seat} rolled ${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}.`,
				),
		),
	),
	...offerLines(offerOf(old), offerOf(next), action),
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
}: {
	readonly before: Option.Option<RoomView>
	readonly after: RoomView
	readonly action: Option.Option<LastAction>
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
			onSome: ([old, next]) => turnLines(old, next, action),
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

/** What this seat can act on in `view`. A push that changes it may have removed the focused control. */
const decisionOf = (view: RoomView) =>
	view.kind === "lobby"
		? view.kind
		: view.kind === "placing"
			? view.view.progress.kind
			: view.view.turn.kind

const tradeName = (draft: TradeTarget) =>
	draft.kind === "proposal"
		? `Your trade offer to seat ${draft.to}`
		: `Your counteroffer to seat ${draft.to}`

const choiceName = (choice: DevelopmentChoice) => `Your ${Str.slice(5)(choice.kind)} choice`

/** Why `after` no longer offers a draft that `before` did, in plain words. */
const closedBecause = (before: PlayerView, after: Option.Option<PlayerView>) =>
	Option.match(after, {
		onNone: () => "the game moved on",
		onSome: after => {
			if (after.phase.kind === "terminal") return "the game ended"
			const offer = offerOf(after)
			const old = offerOf(before)

			if (
				Option.isSome(offer) &&
				!Option.exists(old, previous => offerEqual(previous, offer.value))
			) {
				const { from, to } = offer.value

				return from === after.own.id
					? "your own offer is open"
					: to === after.own.id
						? `seat ${from} offered you a trade`
						: `seat ${from} offered seat ${to} a trade, and no one else may propose while it is open`
			}

			if (Option.isSome(old) && Option.isNone(offer))
				return `seat ${old.value.from}'s offer to ${old.value.to === after.own.id ? "you" : `seat ${old.value.to}`} closed`

			return before.phase.kind !== "terminal" && before.phase.seat !== after.phase.seat
				? `seat ${before.phase.seat} ended the turn`
				: "the game moved on"
		},
	})

type Drafts = Pick<OnlineModel, "tradeDraft" | "discardDraft" | "developmentHand">

/**
 * The survive-or-close rule for drafts, over (draft kind, new view). A draft
 * survives exactly while the new view still offers this seat what it drafts: a
 * trade while that proposal or counter is offered, a discard while this seat
 * owes one, a card choice while that play is offered, and the revealed hand
 * while it is this seat's running turn. What survives keeps every typed field.
 * Each closed draft gets a line saying why, except one spent by `spent`, the
 * kind of this seat's own accepted action.
 */
const settleDrafts = ({
	drafts,
	before,
	after,
	spent,
}: {
	readonly drafts: Drafts
	readonly before: PlayerView
	readonly after: Option.Option<PlayerView>
	readonly spent: Option.Option<LastAction["kind"]>
}) => {
	const survive = <A>(draft: Option.Option<A>, offered: (draft: A, view: PlayerView) => boolean) =>
		Option.filter(draft, draft => Option.exists(after, view => offered(draft, view)))

	const developmentHand = Option.map(
		survive(drafts.developmentHand, (_, view) => developmentShown(view)),
		hand => ({
			...hand,
			choice: survive(hand.choice, (choice, view) =>
				Option.isSome(chosenPlay({ plays: developmentAttempts(view).plays, choice })),
			),
		}),
	)

	const kept: Drafts = {
		tradeDraft: survive(drafts.tradeDraft, (draft, view) =>
			Option.isSome(tradeExpected({ view, target: draft })),
		),
		discardDraft: survive(drafts.discardDraft, (_, view) => view.turn.kind === "discarding"),
		developmentHand,
	}

	const closed = <A>(
		old: Option.Option<A>,
		now: Option.Option<A>,
		name: (draft: A) => string,
		spentBy: (draft: A) => LastAction["kind"],
	) =>
		Option.toArray(
			Option.map(
				Option.filter(old, draft => Option.isNone(now) && !Option.contains(spent, spentBy(draft))),
				draft => `${name(draft)} closed because ${closedBecause(before, after)}.`,
			),
		)

	const choice = (hand: Drafts["developmentHand"]) => Option.flatMap(hand, hand => hand.choice)

	return {
		kept,
		closed: [
			...closed(drafts.tradeDraft, kept.tradeDraft, tradeName, draft =>
				draft.kind === "proposal" ? "propose-trade" : "counter-trade",
			),
			...closed(
				drafts.discardDraft,
				kept.discardDraft,
				() => "Your discard",
				() => "discard",
			),
			...closed(
				choice(drafts.developmentHand),
				choice(developmentHand),
				choiceName,
				choice => choice.kind,
			),
		],
	}
}

/** Replaces the held view, keeping each draft the new view still allows. */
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
		}

	if (!isNewer({ held: model.held, incoming: frame })) return { model }
	const before = Option.map(model.held, held => held.view)

	const action =
		frame.view.kind === "playing" &&
		Option.exists(model.held, held => held.version + 1 === frame.version)
			? frame.view.action
			: Option.none()

	const own = Option.map(
		Option.filter(action, ({ seat }) => seat === viewer),
		({ kind }) => kind,
	)

	const { kept, closed } = Option.match(heldPlayer(model), {
		onNone: () => ({ kept: initialUi, closed: [] }),
		onSome: old =>
			settleDrafts({
				drafts: model,
				before: old,
				after: playerOf(Option.some(frame.view)),
				spent: own,
			}),
	})

	// The focus rule. Focus moves only when what this seat can act on changes: a pushed view
	// that hands this seat a decision, takes away one it held, or closes one of its drafts
	// moves focus to the new decision, or else the turn status. A view this seat's own action
	// produced, or one that lands while this tab's action awaits its answer, leaves focus to
	// the room's Accepted or Rejected, which moves it the same way.
	const refocus =
		Option.isNone(model.pending) &&
		Option.isNone(own) &&
		(Array.isArrayNonEmpty(closed) ||
			Option.exists(
				before,
				view =>
					decisionOf(view) !== decisionOf(frame.view) && (mustAct(view) || mustAct(frame.view)),
			))

	return {
		model: {
			...model,
			seat: Option.some(viewer),
			held: Option.some(frame),
			developmentHand: kept.developmentHand,
			tradeDraft: kept.tradeDraft,
			discardDraft: kept.discardDraft,
			draftNotice: Array.isArrayNonEmpty(closed)
				? Option.some(Array.join(closed, " "))
				: Option.none(),
			selectedMaritime: Option.none(),
			selectedAttempt: Option.none(),
			placementError: Option.none(),
			log: [
				...model.log,
				...(Option.isNone(before) && frame.view.kind !== "lobby"
					? // A first view after a load is adopted as it stands; diffing it against an empty
						// board would list every piece already placed as if it had just been placed.
						[`Rejoined the room as seat ${viewer}.`]
					: describeChange({ before, after: frame.view, action })),
			].slice(-10),
		},
		commands: refocus ? [FocusOnline({ selector: focusFor(frame.view) })] : [],
	}
}

const reply = (model: OnlineModel, id: Option.Option<number>) =>
	Option.isSome(id) && Option.exists(model.pending, pending => pending === id.value)

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const updateOnline = (model: OnlineModel, message: Message): Return =>
	Message.match<Return>(message, {
		ClickedCreateRoom: () =>
			Option.isSome(model.code) || model.request.kind !== "none"
				? { model }
				: {
						model: { ...model, request: { kind: "creating" }, notice: Option.none() },
						commands: [CreateRoom({ origin: model.origin })],
					},
		CreatedRoom: ({ code }) =>
			model.request.kind !== "creating"
				? { model }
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
						commands: [ReplaceUrl({ url: `/r/${code}` })],
					},
		FailedCreateRoom: ({ reason }) =>
			model.request.kind !== "creating"
				? { model }
				: {
						model: {
							...model,
							request: { kind: "none" },
							notice: Option.some(`Could not create a room. ${refusalText(reason)}`),
						},
					},
		ClickedJoin: () =>
			Option.isNone(model.code) ||
			model.request.kind !== "none" ||
			(model.connection.kind !== "idle" && !offersJoin(model))
				? { model }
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
						commands: [ClaimSeat({ origin: model.origin, code: model.code.value, seat: "B" })],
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

			if (model.request.kind !== "claiming" && model.request.kind !== "probing") return { model }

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
				),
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
				}

			if (model.request.kind !== "probing") return { model }
			const settled: OnlineModel = { ...model, request: { kind: "none" }, refusals: noRefusals }

			if (reason === "room-unavailable")
				return {
					model: {
						...settled,
						connection: { kind: "unavailable" },
						notice: Option.some(refusalText(reason)),
					},
				}

			if (Option.isSome(refusalControl(reason)))
				return {
					model: {
						...settled,
						connection: { kind: "refused", refusal: reason },
						notice: Option.some(refusalText(reason)),
					},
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
				return { model }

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
				return { model }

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
					}
				: { model },
		ClickedReloadRoom: () =>
			Option.match(model.code, {
				onNone: () => ({ model }),
				onSome: code => ({ model, commands: [ReloadRoom({ href: `${model.origin}/r/${code}` })] }),
			}),
		ClickedCopyInvite: () =>
			Option.match(inviteLink(model), {
				onNone: () => ({ model }),
				onSome: link => ({ model, commands: [CopyInvite({ link })] }),
			}),
		CopiedInvite: ({ copied }) =>
			// A copy that finishes after the host removed this player must not hide why they left.
			model.connection.kind === "stopped" && model.connection.reason === "removed"
				? { model }
				: {
						model: {
							...model,
							notice: Option.some(
								copied ? "Invite link copied." : "Copy failed. Select the link and copy it.",
							),
						},
					},
		OpenedSocket: ({ epoch }) =>
			model.connection.kind !== "connecting" || model.connection.epoch !== epoch
				? { model }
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
						commands: [ConfirmStable({ epoch })],
					},
		HeldConnection: ({ epoch }) =>
			model.connection.kind !== "open" || model.connection.epoch !== epoch
				? { model }
				: { model: { ...model, connection: { kind: "open", epoch, attempt: 0 } } },
		FailedSocket: ({ epoch }) => {
			// A model restored while open (a hot reload) re-acquires its socket; a failure there is a drop.
			if (model.connection.kind === "open" && model.connection.epoch === epoch)
				return wait(model, model.connection.attempt + 1, lostText(model))

			if (model.connection.kind !== "connecting" || model.connection.epoch !== epoch)
				return { model }

			// A first connection without a seat cookie for this room fails; this browser must join.
			if (!model.connection.seated && Option.isNone(model.held))
				return { model: { ...model, connection: { kind: "idle" } } }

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
					ClaimSeat({ origin: model.origin, code: model.code.value, seat: model.seat.value }),
				],
			}
		},
		ReleasedSocket: () => ({ model }),
		ClosedSocket: ({ epoch, code, reason }) => {
			if (model.connection.kind !== "open" || model.connection.epoch !== epoch) return { model }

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
				}

			if (reason === "room-unavailable")
				return {
					model: {
						...model,
						connection: { kind: "unavailable" },
						pending: Option.none(),
						notice: Option.some(refusalText("room-unavailable")),
					},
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
				}

			return wait(model, model.connection.attempt + 1, lostText(model))
		},
		ElapsedReconnectDelay: ({ epoch }) =>
			model.connection.kind !== "waiting" ||
			model.connection.epoch !== epoch ||
			model.request.kind !== "none"
				? { model }
				: { model: connect(model, model.connection.attempt) },
		ReceivedFrame: ({ epoch, message }) => {
			if (model.connection.kind !== "open" || model.connection.epoch !== epoch) return { model }

			switch (message.kind) {
				case "view":
					return receive(model, message)
				case "accepted":
					return !reply(model, Option.some(message.id))
						? { model }
						: {
								model: { ...model, pending: Option.none() },
								commands: Option.toArray(
									Option.map(model.held, frame => FocusOnline({ selector: focusFor(frame.view) })),
								),
							}
				case "rejected": {
					// A rejection without an id answers the one pending action: the room could not read it.
					const answers = reply(model, message.id) || Option.isNone(message.id)

					const settled: OnlineModel = {
						...model,
						pending: answers ? Option.none() : model.pending,
						placementError: Option.some(
							message.reason.kind === "turn" && message.reason.reason.kind === "stale-token"
								? staleText(model)
								: rejectionText(message.reason),
						),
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
						// The answered control was disabled while it waited, which drops its focus.
						commands: answers
							? Option.toArray(
									Option.map(model.held, frame => FocusOnline({ selector: focusFor(frame.view) })),
								)
							: [],
					}
				}
			}
		},
		ReceivedMalformedFrame: ({ epoch }) =>
			model.connection.kind !== "open" || model.connection.epoch !== epoch
				? { model }
				: error(model, "The room sent a frame this page cannot read. Reload to continue."),
		SentFrame: () => ({ model }),
		FailedSend: ({ id, reason }) => {
			const sendText =
				reason === "encode"
					? "This page could not encode that action, so it was not sent. Reload the page."
					: notSentText

			if (reply(model, Option.some(id)))
				return error({ ...model, pending: Option.none() }, sendText)

			// A drop processed first already abandoned this action; its failed send still proves
			// the room never saw it, so say so. An older action's late failure is not news.
			return id === model.nextId - 1 ? error(model, sendText) : { model }
		},
		TimedOutReply: ({ id }) => {
			if (!reply(model, Option.some(id))) return { model }

			// A socket that stays silent is treated as half-open. The next view decides what applied.
			return model.connection.kind === "open"
				? wait(
						model,
						model.connection.attempt + 1,
						"The room did not answer within 10 seconds. Reconnecting; your last action may not have applied.",
					)
				: { model: { ...model, pending: Option.none() } }
		},
		AttemptedTurn: ({ attempt }) => submit(model, attempt),
		AttemptedPlacement: ({ attempt }) => submit(model, attempt.attempt),
		SubmittedDiscard: ({ expected }) =>
			Result.match(parseDiscard(Option.getOrElse(model.discardDraft, () => blankFields)), {
				onFailure: () => error(model, "Enter a whole number for every resource."),
				onSuccess: cards => submit(model, { kind: "discard", expected, cards }),
			}),
		SubmittedTrade: ({ target, expected }) =>
			Option.match(
				Option.filter(model.tradeDraft, draft => sameTarget(draft, target)),
				{
					onNone: () => ({ model }),
					onSome: draft =>
						Result.match(parseTrade(draft), {
							onFailure: () =>
								error(model, "Enter whole card counts from 0 to 19 for every resource."),
							onSuccess: terms => submit(model, tradeAttempt({ draft, expected, terms })),
						}),
				},
			),
		SubmittedDevelopment: ({ id, attempt }) =>
			Option.exists(
				model.developmentHand,
				hand =>
					hand.id === id &&
					Option.exists(Option.all([hand.choice, choiceOf(attempt)]), ([held, sent]) =>
						Schema.toEquivalence(DevelopmentChoice)(held, sent),
					),
			)
				? submit(model, attempt)
				: { model },
		RevealedDevelopment: () =>
			!Option.exists(heldPlayer(model), developmentShown)
				? { model }
				: {
						model: {
							...model,
							developmentEpoch: model.developmentEpoch + 1,
							developmentHand: Option.some({
								id: model.developmentEpoch + 1,
								choice: Option.none(),
							}),
						},
					},
		ConcealedDevelopment: () => ({ model: { ...model, developmentHand: Option.none() } }),
		ChoseDevelopment: ({ id, choice }) =>
			Option.isNone(model.developmentHand) || model.developmentHand.value.id !== id
				? { model }
				: {
						model: { ...model, developmentHand: Option.some({ id, choice }) },
						commands: Option.isNone(model.developmentHand.value.choice)
							? [FocusOnline({ selector: "#development-choice" })]
							: [],
					},
		CancelledDevelopment: ({ id }) =>
			Option.isNone(model.developmentHand) ||
			model.developmentHand.value.id !== id ||
			Option.isNone(model.developmentHand.value.choice)
				? { model }
				: {
						model: {
							...model,
							developmentEpoch: model.developmentEpoch + 1,
							developmentHand: Option.some({
								id: model.developmentEpoch + 1,
								choice: Option.none(),
							}),
						},
						commands: [
							FocusOnline({
								selector: `#development-open-${model.developmentHand.value.choice.value.kind}`,
							}),
						],
					},
		OpenedTrade: ({ target }) =>
			!Option.exists(heldPlayer(model), view => Option.isSome(tradeExpected({ view, target })))
				? { model }
				: {
						model: {
							...model,
							tradeDraft: Option.some({ ...target, give: blankFields, receive: blankFields }),
						},
						commands: [FocusOnline({ selector: "#trade-give-lumber" })],
					},
		EditedTrade: ({ target, side, resource, value }) =>
			Option.match(
				Option.filter(model.tradeDraft, draft => sameTarget(draft, target)),
				{
					onNone: () => ({ model }),
					onSome: draft => ({
						model: {
							...model,
							tradeDraft: Option.some({ ...draft, [side]: { ...draft[side], [resource]: value } }),
						},
					}),
				},
			),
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
		}),
		EditedDiscard: ({ resource, value }) =>
			!Option.exists(heldPlayer(model), view => view.turn.kind === "discarding")
				? { model }
				: {
						model: {
							...model,
							discardDraft: Option.some({
								...Option.getOrElse(model.discardDraft, () => blankFields),
								[resource]: value,
							}),
						},
					},
		SelectedTarget: ({ attempt }) => ({ model: { ...model, selectedAttempt: attempt } }),
		SelectedBuildKind: ({ kind }) => ({
			model: { ...model, buildKind: kind, selectedAttempt: Option.none() },
		}),
		ToggledTopology: ({ isChecked }) => ({ model: { ...model, isTopologyVisible: isChecked } }),
		FailedBoardRendering: ({ message }) => ({
			model: { ...model, renderError: Option.some(message) },
		}),
		FinishedBoardAnimation: ({ id }) => ({
			model: {
				...model,
				animationRequests: Array.filter(model.animationRequests, request => request.id !== id),
			},
		}),
		CompletedPlacementFocus: () => ({ model }),
		CompletedNavigation: () => ({ model }),
		RequestedUrl: () => ({ model }),
		ChangedUrl: () => ({ model }),
	})
