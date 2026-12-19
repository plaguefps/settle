import type * as HttpClientError from "effect/http/HttpClientError"
import { Clipboard } from "@effect/platform-browser"
import {
	SeatId,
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
import { Command, Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardAnimation, BoardAttempt } from "../canvas/board-renderer"
import {
	isNewer,
	RoomSocket,
	roomSocketLayer,
	sendMessage,
	socketUrl,
	type ConnectionRequest,
} from "../connections/room"
import { BuildKind, formatTerms, Message } from "./message"
import {
	DiscardField,
	focusInSight,
	focusOn,
	MaritimePair,
	StatusBanner,
	PlacementTarget,
	RollButton,
	TradeClose,
	TurnStatus,
	VictimButton,
} from "./refs"

const UiFields = {
	animationRequests: Schema.Array(BoardAnimation),
	placementError: Schema.Option(Schema.String),
	selectedAttempt: Schema.Option(BoardAttempt),
	buildKind: BuildKind,
	log: Schema.Array(Schema.String),
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
}

const initialUi = {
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
	 * clock ran out, so the room disconnected it, and a bot plays it while any
	 * player is connected; Join again takes the seat back.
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

/**
 * The room owns the game; this browser holds only the latest
 * view the room sent its seat, never a `Game` or a `Setup`.
 */
export const AppModel = Schema.Struct({
	...UiFields,
	origin: Schema.String,
	code: Schema.Option(RoomCode),
	/**
	 * Whether a create, claim, or probe awaits its reply. At most one is in
	 * flight, so update refuses to start another; the view names the running
	 * one with `h.isRunning`, which update cannot read.
	 */
	requesting: Schema.Boolean,
	connection: Connection,
	/** The highest connection epoch used so far. Stale socket events name older epochs. */
	epoch: Schema.Int,
	/**
	 * Whether the current connection carries the join marker. `asked`: the player
	 * chose to open it, by loading the page or with Join again, and no marked
	 * socket has opened yet, so each retry carries the marker too. `opened`: the
	 * marked socket opened. It keeps the marker in its URL, and a reconnect after
	 * it drops goes back to `none`, so the room closes that one for inactivity
	 * rather than hand an absent seat back.
	 */
	joining: Schema.Literals(["none", "asked", "opened"]),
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

export type AppModel = typeof AppModel.Type

const host: SeatId = "A"

const noRefusals = { unopened: 0, confirmed: false }

export const initApp = ({
	origin,
	code,
}: {
	readonly origin: string
	readonly code: Option.Option<RoomCode>
}): AppModel => ({
	...initialUi,
	origin,
	code,
	requesting: false,
	connection: Option.isSome(code)
		? { kind: "connecting", epoch: 1, attempt: 0, seated: false }
		: { kind: "idle" },
	epoch: Option.isSome(code) ? 1 : 0,
	joining: Option.isSome(code) ? "asked" : "none",
	seat: Option.none(),
	held: Option.none(),
	nextId: 1,
	pending: Option.none(),
	notice: Option.none(),
	refusals: noRefusals,
})

/**
 * The seats this browser may remove now: in the lobby the host may remove every
 * other taken seat, and during a game only a player who took a bot's seat.
 */
export const removableSeats = (model: AppModel): ReadonlyArray<SeatId> =>
	Option.match(model.held, {
		onNone: () => [],
		onSome: ({ view, overBots }) => {
			if (view.viewer !== host) return []

			if (view.kind === "lobby")
				return Array.flatMap(view.seats, ({ id, claimed }) => (claimed && id !== host ? [id] : []))

			return view.kind === "playing" && view.view.phase.kind === "terminal" ? [] : overBots
		},
	})

/** What the room connection needs from the model, if anything. */
export const connectionRequest = (model: AppModel): Option.Option<ConnectionRequest> => {
	const { connection } = model

	if (Option.isNone(model.code) || (connection.kind !== "connecting" && connection.kind !== "open"))
		return Option.none()

	return Option.some({
		url: socketUrl({
			origin: model.origin,
			code: model.code.value,
			join: model.joining !== "none",
		}),
		epoch: connection.epoch,
	})
}

export const inviteLink = (model: AppModel) =>
	Option.map(model.code, code => `${model.origin}/r/${code}`)

/** The player view this browser holds, while the room is in play. */
export const heldPlayer = (model: AppModel): Option.Option<PlayerView> =>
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
	"You were disconnected for inactivity: your turn ran out of time. While another player is connected, a bot plays your seat; otherwise the game waits for you. Join again to take it back."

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

export class CreateRoom extends Command.Service<CreateRoom>()("rooms/CreateRoom", {
	args: { origin: Schema.String },
	success: Message,
}) {}

export const createRoomLayer = CreateRoom.toLayer(
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		return ({ origin }) =>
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
				Effect.provideService(HttpClient.HttpClient, client),
			)
	}),
)

const ClaimArgs = Schema.Struct({ origin: Schema.String, code: RoomCode, seat: SeatId })

/**
 * One claim: the seat the room assigned, or why it gave none. With `heldOnly`
 * the room never assigns a seat this browser does not already hold.
 */
const claim = ({ origin, code, seat }: typeof ClaimArgs.Type, heldOnly: boolean) =>
	Effect.gen(function* () {
		const rooms = yield* roomsClient(origin)
		const claimed = yield* rooms.claim({ params: { code }, payload: { seat, heldOnly } })

		return claimed.seat
	}).pipe(
		Effect.timeout(requestTimeout),
		Effect.mapError(requestFailure),
		Effect.catchDefect(() => Effect.fail("client-error")),
	)

/** The player's own claim, from Join. */
export class ClaimSeat extends Command.Service<ClaimSeat>()("rooms/ClaimSeat", {
	args: ClaimArgs,
	success: Message,
}) {}

export const claimSeatLayer = ClaimSeat.toLayer(
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		return args =>
			claim(args, false).pipe(
				Effect.match({
					onSuccess: seat => Message.ClaimedSeat({ seat }),
					onFailure: reason => Message.RefusedClaim({ reason }),
				}),
				Effect.provideService(HttpClient.HttpClient, client),
			)
	}),
)

/**
 * A claim the tab sends by itself, only to learn why the socket keeps failing;
 * see {@link probeAfter}. It asks only for a seat this browser already holds,
 * so it can never take a free seat or a bot's. Its own Command, so the buttons
 * never say "Joining…" for it.
 */
export class ProbeSeat extends Command.Service<ProbeSeat>()("rooms/ProbeSeat", {
	args: ClaimArgs,
	success: Message,
}) {}

export const probeSeatLayer = ProbeSeat.toLayer(
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		return args =>
			claim(args, true).pipe(
				Effect.match({
					onSuccess: seat => Message.ProbedSeat({ seat }),
					onFailure: reason => Message.RefusedProbe({ reason }),
				}),
				Effect.provideService(HttpClient.HttpClient, client),
			)
	}),
)

export class SendFrame extends Command.Service<SendFrame>()("rooms/SendFrame", {
	args: { message: ClientMessage },
	success: Message,
	// Sends leave in the order update issued them.
	mode: "queue",
}) {}

export const sendFrameLayer = SendFrame.toLayer(
	RoomSocket.pipe(
		Effect.service,
		Effect.map(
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
	),
)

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

/** How long a tab waits before it claims again while the only bot it could replace takes its turn. */
export const claimRetry = Duration.seconds(1)

/** Fires when it is time to claim again after a `bot-turn` refusal. */
export const WaitToClaim = Command.make("WaitToClaim", {}, () =>
	Effect.sleep(claimRetry).pipe(Effect.as(Message.ElapsedClaimDelay())),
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
}) {}

export const copyInviteLayer = CopyInvite.toLayer(
	Clipboard.Clipboard.pipe(
		Effect.service,
		Effect.map(
			clipboard =>
				({ link }) =>
					clipboard.writeString(link).pipe(
						Effect.as(Message.CopiedInvite({ copied: true })),
						Effect.catchTag("ClipboardError", () =>
							Effect.succeed(Message.CopiedInvite({ copied: false })),
						),
					),
		),
	),
)

/** The Layers the app's Commands run with, given the platform's HttpClient, Clipboard and WebSocket. */
export const appCommands = Layer.mergeAll(
	createRoomLayer,
	claimSeatLayer,
	probeSeatLayer,
	sendFrameLayer,
	copyInviteLayer,
).pipe(Layer.provideMerge(roomSocketLayer))

/**
 * The root component's definition. `updateApp` below is typed against it,
 * and `application.ts` finishes it with the view, which imports this module.
 */
export const AppDef = Html.component({
	name: "App",
	props: Schema.Struct({ origin: Schema.String, code: Schema.Option(RoomCode) }),
	model: AppModel,
	message: Message,
})

/** A step of the root's update: `$` itself, or what one of its methods returned. */
type Next = Component.Step<AppModel, Message, never>

/** Appends `lines` to the game log, which keeps its last ten entries. */
const appendLog = (lines: ReadonlyArray<string>) => (log: ReadonlyArray<string>) =>
	Array.takeRight(Array.appendAll(log, lines), 10)

const refusalText = (reason: string) =>
	Match.value(reason).pipe(
		Match.when("no-room", () => "This room does not exist. Check the invite link."),
		Match.when("started", () => "This game has no seat left to join."),
		Match.when(
			"no-seat",
			() => "This browser no longer holds a seat in this room. Reload the room to join again.",
		),
		Match.when("bot-turn", () => "The only bot is taking its turn. You join when it ends."),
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
			"not-removable": () =>
				"That seat cannot be removed. During a game, only a player who took a bot's seat can be.",
			full: () => "Every seat in this room is taken, so no bot can join.",
			roster: () => "The game needs seats A to C or A to D claimed before it can start.",
			"wrong-phase": () => "The room rejected that action: the game has moved on.",
			malformed: () => "The room could not read that message.",
			"too-large": () => "That message was too large for the room.",
			"room-unavailable": () => "This room is unavailable right now. Try again later.",
			absent: () =>
				"Your turn ran out of time, so you are away. Join again to take your seat back.",
		}),
	)

/**
 * Opens a socket under a new epoch. `join` marks it as the player's own join,
 * so it may take back a seat the bot is playing. A retry of a join that has
 * not opened is still that join; a reconnect after an open never is one.
 */
const connect = (step: Next, attempt: number, join = false) =>
	step.evolve({
		epoch: step.model.epoch + 1,
		joining: join || step.model.joining === "asked" ? "asked" : "none",
		connection: { kind: "connecting", epoch: step.model.epoch + 1, attempt, seated: true },
	})

/** The player's claim. The room assigns the seat; the named one is a placeholder. */
const claimAnySeat = (origin: string, code: RoomCode) => ClaimSeat.make({ origin, code, seat: "B" })

/** Takes the seat a claim returned. A view held for a seat this browser lost no longer applies. */
const seated = (step: Next, seat: SeatId) =>
	step.evolve({
		requesting: false,
		seat: Option.some(seat),
		held: Option.filter(frame => frame.view.viewer === seat),
		refusals: noRefusals,
	})

/**
 * The notice for a socket that dropped. An action still awaiting its reply is
 * abandoned, never resent; the notice says so beside the lost connection.
 */
const lostText = (model: AppModel) =>
	Option.isSome(model.pending)
		? "Connection lost. Reconnecting. Your last action got no reply and will not be resent; the board will show whether it applied."
		: "Connection lost. Reconnecting."

/** Drops the socket and retries after a backoff. A pending action is abandoned, never resent. */
const wait = (step: Next, attempt: number, notice: string) =>
	step
		.evolve({
			connection: { kind: "waiting", epoch: step.model.epoch, attempt },
			pending: Option.none(),
			notice: Option.some(notice),
		})
		.run(WaitToReconnect.make({ epoch: step.model.epoch, attempt }))

/** The retry notice for a socket that failed before opening. */
const unreachable = (attempt: number) =>
	attempt >= joinOfferAttempts
		? `Could not connect (attempt ${attempt}). The server may be down, or this browser's seat cookie is gone. Keep waiting, or join again to take a seat.`
		: `Could not reach the room. Retrying (attempt ${attempt}).`

const failedAttempts = (connection: Connection) =>
	connection.kind === "open" || connection.kind === "waiting" || connection.kind === "connecting"
		? connection.attempt
		: 0

/** Whether the banner offers to join again: the seat may be gone, or the room never accepted it. */
export const offersJoin = (model: AppModel) =>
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

const send = (step: Next, message: (id: number) => ClientMessage) => {
	const id = step.model.nextId

	return step
		.evolve({ nextId: id + 1, pending: Option.some(id), placementError: Option.none() })
		.run(SendFrame.make({ message: message(id) }), AwaitReply.make({ id }))
}

const error = (step: Next, text: string) => step.evolve({ placementError: Option.some(text) })

/** Shown when an action is attempted with no open socket. It clears once a socket opens. */
export const notConnectedText = "Not connected to the room. Wait for the connection to return."

/** Shown when the socket refused an action outright, so the room never saw it. */
export const notSentText = "Not connected to the room. Your action was not sent."

const submit = (step: Next, attempt: SetupAttempt | TurnAttempt) => {
	if (step.model.connection.kind !== "open") return error(step, notConnectedText)

	if (Option.isSome(step.model.pending))
		return error(step, "Waiting for the room to answer your last action.")

	return send(step, id => ({ kind: "submit", id, attempt }))
}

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

/** The seats a frame says the bot plays: absent players' seats, and the seats bots hold. */
type BotStatus = Pick<View, "absent" | "bots">

/** Offers are public: a new or changed offer is logged with its terms, and a closed one by who closed it. */
const offerLines = (
	old: Option.Option<TradeOffer>,
	next: Option.Option<TradeOffer>,
	action: Option.Option<LastAction>,
	{ absent, bots }: BotStatus,
) =>
	Option.match(next, {
		onNone: () =>
			Option.match(old, {
				onNone: () => [],
				onSome: ({ from, to, terms }) => [
					action.pipe(
						Option.filter(({ kind }) => kind === "accept-trade" || kind === "close-trade"),
						Option.match({
							onNone: () => "The trade offer closed.",
							onSome: ({ seat, kind, auto }) =>
								kind === "accept-trade"
									? `Seat ${seat} accepted seat ${from} to seat ${to}: ${formatTerms(terms)}. Both payments transferred. Bank unchanged.`
									: seat === to && bots.includes(seat)
										? `The bot in seat ${seat} declined the offer from seat ${from}: ${formatTerms(terms)}. No cards moved.`
										: auto && seat === from
											? `The offer from seat ${from} to seat ${to} expired: ${formatTerms(terms)}. No cards moved.`
											: auto && seat === to && absent.includes(seat)
												? `The bot declined for absent seat ${seat} the offer from seat ${from}: ${formatTerms(terms)}. No cards moved.`
												: `Seat ${seat} closed seat ${from} to seat ${to}: ${formatTerms(terms)}. No cards moved.`,
						}),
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

	return Option.all([
		Array.findFirst(Resource.literals, resource => next.bank[resource] > old.bank[resource]),
		Array.findFirst(Resource.literals, resource => next.bank[resource] < old.bank[resource]),
	]).pipe(
		Option.map(
			([give, receive]) =>
				`Seat ${seat} traded ${next.bank[give] - old.bank[give]} ${give} for 1 ${receive}.`,
		),
		Option.toArray,
	)
}

/**
 * A move the room made for a player: their clock ran out, or their seat is
 * absent and the bot plays it. A cancelled offer has its own line, and a bot
 * seat's own moves read like any other seat's.
 */
const roomMoveLines = (action: Option.Option<LastAction>, absent: ReadonlyArray<SeatId>) =>
	action.pipe(
		Option.filter(({ auto, kind }) => auto && kind !== "close-trade"),
		Option.map(({ seat, kind }) =>
			absent.includes(seat)
				? `The bot played ${kind} for absent seat ${seat}.`
				: `Seat ${seat}'s clock ran out; the room played ${kind} for it.`,
		),
		Option.toArray,
	)

/** Who plays the seats, as a frame says it. */
type Seating = Pick<View, "absent" | "bots" | "overBots">

const nobody: Seating = { absent: [], bots: [], overBots: [] }

/**
 * Seats whose player went away or joined again since the held view, and seats
 * that passed to or from a bot: one the host added or removed in the lobby, or
 * one a player took from a bot or lost to it again.
 */
const seatingLines = (held: Option.Option<Seating>, after: Seating) => {
	const before = Option.getOrElse(held, () => nobody)

	const lines = (seats: ReadonlyArray<SeatId>, changed: (seat: SeatId) => Option.Option<string>) =>
		Array.getSomes(Array.map(seats, changed))

	return [
		...lines(after.absent, seat =>
			before.absent.includes(seat)
				? Option.none()
				: Option.some(
						`Seat ${seat} ran out of time and is away. A bot plays it until it joins again.`,
					),
		),
		...lines(before.absent, seat =>
			// The host may remove a player who is away: then the bot has the seat, not its player.
			after.absent.includes(seat) || after.bots.includes(seat)
				? Option.none()
				: Option.some(`Seat ${seat} joined again.`),
		),
		...lines(before.bots, seat =>
			after.bots.includes(seat)
				? Option.none()
				: Option.some(
						after.overBots.includes(seat)
							? `A player took over seat ${seat} from its bot.`
							: `The bot left seat ${seat}.`,
					),
		),
		...lines(after.bots, seat =>
			before.bots.includes(seat)
				? Option.none()
				: Option.some(
						before.overBots.includes(seat)
							? `The bot took seat ${seat} back.`
							: `A bot took seat ${seat}.`,
					),
		),
	]
}

const turnLines = (
	old: PlayerView,
	next: PlayerView,
	action: Option.Option<LastAction>,
	played: BotStatus,
) => [
	...roomMoveLines(action, played.absent),
	...Option.match(action, { onNone: () => [], onSome: action => actionLines(old, next, action) }),
	...countLines(old, next),
	...rollOf(next).pipe(
		Option.flatMap(({ seat, dice }) =>
			// The roll is new when the held view still awaited a roll, or showed another seat's turn:
			// a tab catching up over skipped views names the seat that rolled, not the one that was due.
			old.phase.kind === "awaiting-roll" ||
			(old.phase.kind !== "terminal" && old.phase.seat !== seat)
				? Option.some(`Seat ${seat} rolled ${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}.`)
				: Option.none(),
		),
		Option.toArray,
	),
	...offerLines(offerOf(old), offerOf(next), action, played),
	...(old.robber !== next.robber ? [`The robber moved to ${next.robber}.`] : []),
	...(old.phase.kind !== "awaiting-roll" &&
	old.phase.kind !== "terminal" &&
	next.phase.kind === "awaiting-roll" &&
	old.phase.seat !== next.phase.seat
		? [`Seat ${old.phase.seat} ended turn. Seat ${next.phase.seat} to roll.`]
		: []),
	...next.winner.pipe(
		Option.filter(() => Option.isNone(old.winner)),
		Option.map(winner => `Seat ${winner.seat} wins with ${winner.total} points.`),
		Option.toArray,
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
	bots,
}: {
	readonly before: Option.Option<RoomView>
	readonly after: RoomView
	readonly action: Option.Option<LastAction>
	/** The seats absent in the room's frame for `after`. */
	readonly absent: ReadonlyArray<SeatId>
	/** The seats bots hold in it. */
	readonly bots: ReadonlyArray<SeatId>
}): ReadonlyArray<string> => {
	const wasLobby = Option.exists(before, view => view.kind === "lobby")

	if (after.kind === "lobby")
		return Option.exists(
			before,
			view => view.kind === "lobby" && seatList(view.seats) === seatList(after.seats),
		)
			? []
			: [`Seats claimed: ${seatList(after.seats)}.`]

	const was = before.pipe(
		playView,
		Option.match({
			onNone: () => ({ roads: [], buildings: [] }),
			onSome: piecesOf,
		}),
	)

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
			onSome: ([old, next]) => turnLines(old, next, action, { absent, bots }),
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
	if (view.kind === "lobby") return focusOn(StatusBanner)

	if (view.kind === "placing")
		return view.view.progress.kind === "waiting" ? focusOn(TurnStatus) : focusOn(PlacementTarget)

	switch (view.view.turn.kind) {
		case "actions":
			return focusOn(MaritimePair)
		case "responding":
			return focusInSight(TradeClose.at("recipient"))
		case "awaiting-roll":
			return focusOn(RollButton)
		case "discarding":
			return focusOn(DiscardField.at("brick"))
		case "free-roads":
		case "moving-robber":
			return focusOn(PlacementTarget)
		case "choosing-victim":
			return focusOn(VictimButton.at(0))
		default:
			return focusOn(TurnStatus)
	}
}

/** Replaces the held view and drops the board target picked on the one it replaces. */
const receive = (step: Next, frame: View) => {
	const model = step.model
	const viewer = frame.view.viewer

	// A view for another seat is never shown. The socket is dropped and the player decides.
	if (Option.isSome(model.seat) && model.seat.value !== viewer)
		return step.evolve({
			connection: { kind: "stopped", reason: "seat-mismatch" },
			pending: Option.none(),
			notice: Option.some(
				`The room sent a view for seat ${viewer}, but this browser holds seat ${model.seat.value}. It was not shown. Reload the room to start over.`,
			),
		})

	const seating = seatingLines(model.held, frame)

	if (!isNewer({ held: model.held, incoming: frame }))
		// The room rearms clocks without a new version when it reloads an older room or retries a
		// move it could not make, and also when a seat changes hands in a game: its player joins
		// again, or a player takes it from a bot or is removed. The held view keeps its state, its
		// drafts and its last action, and takes the new clocks and who plays each seat.
		return Option.exists(
			model.held,
			held => !isNewer({ held: Option.some(frame), incoming: held }) && !sameStatus(held, frame),
		)
			? step.evolve({
					held: Option.map(held => ({
						...held,
						clocks: frame.clocks,
						absent: frame.absent,
						bots: frame.bots,
						overBots: frame.overBots,
					})),
					log: appendLog(seating),
				})
			: step
	const before = Option.map(model.held, held => held.view)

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

	const next = step.evolve({
		seat: Option.some(viewer),
		held: Option.some(frame),
		selectedAttempt: Option.none(),
		placementError: Option.none(),
		log: appendLog(
			Option.isNone(before) && frame.view.kind !== "lobby"
				? // A first view after a load is adopted as it stands; diffing it against an empty
					// board would list every piece already placed as if it had just been placed.
					[
						frame.overBots.includes(viewer)
							? `You play seat ${viewer} in place of a bot.`
							: `Rejoined the room as seat ${viewer}.`,
					]
				: [
						...seating,
						...describeChange({
							before,
							after: frame.view,
							action,
							absent: frame.absent,
							bots: frame.bots,
						}),
					],
		),
	})

	return decided ? next.run(focusFor(frame.view)) : next
}

const clocksEqual = Schema.toEquivalence(View.fields.clocks)

const seatsEqual = Schema.toEquivalence(Schema.Array(SeatId))

/** The public room status a view carries beside its game state: the clocks, and who plays each seat. */
const sameStatus = (held: View, frame: View) =>
	clocksEqual(held.clocks, frame.clocks) &&
	seatsEqual(held.absent, frame.absent) &&
	seatsEqual(held.bots, frame.bots) &&
	seatsEqual(held.overBots, frame.overBots)

const reply = (model: AppModel, id: Option.Option<number>) =>
	Option.isSome(id) && Option.exists(model.pending, pending => pending === id.value)

/** The root's update: one handler per message, each returning the next Model or a step. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Effect UI calls an update with its `$` and message.
export const updateApp = AppDef.update({
	ClickedCreateRoom: $ =>
		Option.isSome($.model.code) || $.model.requesting
			? $.model
			: $.evolve({ requesting: true, notice: Option.none() }).run(
					CreateRoom.make({ origin: $.model.origin }),
				),
	CreatedRoom: ($, { code }) =>
		!$.model.requesting
			? $.model
			: connect(
					$.evolve({ code: Option.some(code), seat: Option.some(host), requesting: false }),
					0,
				).run(ReplaceUrl.make({ url: `/r/${code}` })),
	FailedCreateRoom: ($, { reason }) =>
		!$.model.requesting
			? $.model
			: $.evolve({
					requesting: false,
					notice: Option.some(`Could not create a room. ${refusalText(reason)}`),
				}),
	ClickedJoin: $ => {
		const { model } = $

		// A seat disconnected for inactivity still holds its cookie: opening a socket takes it back.
		if (isInactive(model.connection) && !model.requesting)
			return connect($.evolve({ notice: Option.none() }), 0, true)

		if (
			Option.isNone(model.code) ||
			model.requesting ||
			(model.connection.kind !== "idle" && !offersJoin(model))
		)
			return model

		// Retrying stops while the claim is in flight, so only one request runs. A tab that was
		// seated stays stopped, so a failed claim still shows Reconnect and Join again.
		return $.evolve({
			connection:
				model.connection.kind === "idle"
					? model.connection
					: { kind: "stopped", reason: "seat-unknown" },
			requesting: true,
			notice: Option.none(),
		}).run(claimAnySeat(model.origin, model.code.value))
	},
	ClaimedSeat: ($, { seat }) =>
		// Join again carries the join marker. A notice about waiting for the seat no longer holds.
		$.model.requesting
			? connect(seated($, seat).evolve({ notice: Option.none() }), 0, true)
			: $.model,
	RefusedClaim: ($, { reason }) => {
		if (!$.model.requesting) return $.model
		const refused = $.evolve({ notice: Option.some(refusalText(reason)) })

		// A bot's seat comes free when its turn ends, so the player's one Join claims until it does.
		// The request counts as running throughout, so nothing else starts meanwhile.
		return reason === "bot-turn"
			? refused.run(WaitToClaim.make())
			: refused.evolve({ requesting: false })
	},
	ElapsedClaimDelay: $ =>
		Option.isSome($.model.code) && $.model.requesting
			? $.run(claimAnySeat($.model.origin, $.model.code.value))
			: $.model,
	ProbedSeat: ($, { seat }) => {
		const { model } = $

		if (!model.requesting) return model

		if (Option.contains(model.seat, seat))
			// The room still maps this browser's cookie to its seat, so the socket is refused for
			// another reason. Keep retrying; after {@link probeAfter} more failures, stop.
			return wait(
				$.evolve({ requesting: false, refusals: { unopened: 0, confirmed: true } }),
				failedAttempts(model.connection),
				`The room still holds seat ${seat} for this browser but did not open its connection. Retrying (attempt ${failedAttempts(model.connection)}).`,
			)

		// The probe takes no seat, so this browser holds another one by now: another of its tabs
		// joined again. Say so. The probe is not a join: its socket carries the marker only if the
		// player's own join has not opened.
		return connect(
			seated($, seat).evolve({
				notice: Option.some(`This browser now holds seat ${seat} in this room.`),
			}),
			0,
		)
	},
	RefusedProbe: ($, { reason }) => {
		const { model } = $

		if (!model.requesting) return model
		const settled = $.evolve({ requesting: false, refusals: noRefusals })

		if (reason === "room-unavailable")
			return settled.evolve({
				connection: { kind: "unavailable" },
				notice: Option.some(refusalText(reason)),
			})

		if (Option.isSome(refusalControl(reason)))
			return settled.evolve({
				connection: { kind: "refused", refusal: reason },
				notice: Option.some(refusalText(reason)),
			})

		// The probe did not reach the room either: keep retrying, and probe again later.
		const attempt = failedAttempts(model.connection)

		return wait(
			settled.evolve({ refusals: { unopened: 0, confirmed: model.refusals.confirmed } }),
			attempt,
			unreachable(attempt),
		)
	},
	ClickedStart: $ =>
		Option.isSome($.model.pending) ||
		$.model.connection.kind !== "open" ||
		!Option.exists($.model.held, frame => frame.view.kind === "lobby" && frame.view.viewer === host)
			? $.model
			: send($.evolve({ notice: Option.none() }), id => ({ kind: "start", id })),
	ClickedRemove: ($, { seat }) =>
		Option.isSome($.model.pending) ||
		$.model.connection.kind !== "open" ||
		!removableSeats($.model).includes(seat)
			? $.model
			: send($.evolve({ notice: Option.none() }), id => ({ kind: "remove", id, seat })),
	ClickedAddBot: $ =>
		Option.isSome($.model.pending) ||
		$.model.connection.kind !== "open" ||
		!Option.exists(
			$.model.held,
			frame =>
				frame.view.kind === "lobby" &&
				frame.view.viewer === host &&
				Array.some(frame.view.seats, shown => !shown.claimed),
		)
			? $.model
			: send($.evolve({ notice: Option.none() }), id => ({ kind: "add-bot", id })),
	ClickedReconnect: $ =>
		// Reconnecting cannot change the seat a cookie maps to, and must not race a claim.
		!$.model.requesting && offersReconnect($.model.connection)
			? connect(
					$.evolve({ notice: Option.none(), refusals: noRefusals }),
					failedAttempts($.model.connection),
				)
			: $.model,
	ClickedReloadRoom: $ =>
		Option.match($.model.code, {
			onNone: () => $.model,
			onSome: code => $.run(ReloadRoom.make({ href: `${$.model.origin}/r/${code}` })),
		}),
	ClickedCopyInvite: $ =>
		Option.match(inviteLink($.model), {
			onNone: () => $.model,
			onSome: link => $.run(CopyInvite.make({ link })),
		}),
	CopiedInvite: ($, { copied }) =>
		// A copy that finishes after the host removed this player must not hide why they left.
		$.model.connection.kind === "stopped" && $.model.connection.reason === "removed"
			? $.model
			: $.evolve({
					notice: Option.some(
						copied ? "Invite link copied." : "Copy failed. Select the link and copy it.",
					),
				}),
	OpenedSocket: ($, { epoch }) => {
		const { connection } = $.model

		if (connection.kind !== "connecting" || connection.epoch !== epoch) return $.model

		return $.evolve({
			connection: { kind: "open", epoch, attempt: connection.attempt },
			joining: $.model.joining === "asked" ? "opened" : $.model.joining,
			refusals: noRefusals,
			// The not-connected hint no longer holds; any other error stays until the next view.
			placementError: Option.filter(text => text !== notConnectedText),
			// A first connection says nothing new, so it keeps the notice it found: after a probe
			// gave this browser another seat, that explanation stays on screen.
			notice:
				connection.attempt > 0 || Option.isSome($.model.held)
					? Option.some("Connected to the room.")
					: $.model.notice,
		}).run(ConfirmStable.make({ epoch }))
	},
	HeldConnection: ($, { epoch }) =>
		$.model.connection.kind !== "open" || $.model.connection.epoch !== epoch
			? $.model
			: $.evolve({ connection: { kind: "open", epoch, attempt: 0 } }),
	FailedSocket: ($, { epoch }) => {
		const { model } = $

		// A model restored while open (a hot reload) re-acquires its socket; a failure there is a drop.
		if (model.connection.kind === "open" && model.connection.epoch === epoch)
			return wait($, model.connection.attempt + 1, lostText(model))

		if (model.connection.kind !== "connecting" || model.connection.epoch !== epoch) return model

		// A first connection without a seat cookie for this room fails; this browser must join.
		if (!model.connection.seated && Option.isNone(model.held))
			return $.evolve({ connection: { kind: "idle" } })

		const attempt = model.connection.attempt + 1
		const unopened = model.refusals.unopened + 1
		const counted = $.evolve({ refusals: { ...model.refusals, unopened } })

		if (unopened < probeAfter) return wait(counted, attempt, unreachable(attempt))

		// A claim already returned this browser's seat, and the socket still fails: stop.
		if (model.refusals.confirmed)
			return counted.evolve({
				connection: { kind: "stopped", reason: "socket-refused" },
				pending: Option.none(),
				notice: Option.some(
					`The room refuses this browser's connection, although it still holds seat ${Option.getOrElse(model.seat, () => "?")} for it. Reconnect to try again, or join again.`,
				),
			})

		// The browser cannot read why an upgrade failed. One claim asks the room: with this
		// browser's cookie it returns the held seat and sets no new one. It asks only for a held
		// seat, so a player the host removed while their socket was down is told so, and is never
		// quietly seated again in a bot's place. A tab that holds no seat, or has a request in
		// flight, does not probe. Neither does a tab in the lobby: it keeps retrying, and its Join
		// again takes a seat only when the player asks.
		if (
			Option.isNone(model.seat) ||
			Option.isNone(model.code) ||
			model.requesting ||
			Option.isSome(model.pending) ||
			!Option.exists(model.held, frame => frame.view.kind !== "lobby")
		)
			return wait(counted, attempt, unreachable(attempt))

		return counted
			.evolve({
				connection: { kind: "waiting", epoch: model.epoch, attempt },
				requesting: true,
				notice: Option.some(
					`Could not connect (attempt ${attempt}). Checking this browser's seat with the room.`,
				),
			})
			.run(ProbeSeat.make({ origin: model.origin, code: model.code.value, seat: model.seat.value }))
	},
	ClosedSocket: ($, { epoch, code, reason }) => {
		const { model } = $

		if (model.connection.kind !== "open" || model.connection.epoch !== epoch) return model

		// The host removed this seat. Nothing retries, probes, or rejoins: a claim would seat
		// this browser again behind the host's back. Only the invite link brings it back.
		if (code === removedClose.code)
			return $.evolve({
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
			})

		// The seat's turn clock ran out. Nothing retries or probes: the
		// player takes the seat back with Join again. The held clocks no longer apply.
		if (code === inactiveClose.code)
			return $.evolve({
				connection: { kind: "stopped", reason: "inactive" },
				held: Option.map(held => ({ ...held, clocks: [] })),
				pending: Option.none(),
				placementError: Option.none(),
				notice: Option.some(
					Option.isSome(model.pending)
						? `${inactiveText} Your last action was not applied.`
						: inactiveText,
				),
			})

		if (reason === "room-unavailable")
			return $.evolve({
				connection: { kind: "unavailable" },
				pending: Option.none(),
				notice: Option.some(refusalText("room-unavailable")),
			})

		if (code === 1008)
			return $.evolve({
				connection: { kind: "stopped", reason: "seat-unknown" },
				pending: Option.none(),
				notice: Option.some(
					"The room no longer recognises this browser's seat. Reconnect to try again, or join to take a seat.",
				),
			})

		return wait($, model.connection.attempt + 1, lostText(model))
	},
	ElapsedReconnectDelay: ($, { epoch }) =>
		$.model.connection.kind !== "waiting" ||
		$.model.connection.epoch !== epoch ||
		$.model.requesting
			? $.model
			: connect($, $.model.connection.attempt),
	ReceivedFrame: ($, { epoch, message }) => {
		const { model } = $

		if (model.connection.kind !== "open" || model.connection.epoch !== epoch) return model

		switch (message.kind) {
			case "view":
				return receive($, message)
			case "accepted":
				if (!reply(model, Option.some(message.id))) return model

				return $.evolve({ pending: Option.none() }).run(
					...model.held.pipe(
						Option.map(frame => focusFor(frame.view)),
						Option.toArray,
					),
				)
			case "rejected": {
				// A rejection without an id answers the one pending action: the room could not read it.
				const answers = reply(model, message.id) || Option.isNone(message.id)

				const settled = $.evolve({
					pending: answers ? Option.none() : model.pending,
					placementError: Option.some(rejectionText(message.reason)),
				})

				return message.reason.kind === "room-unavailable"
					? settled.evolve({
							connection: { kind: "unavailable" },
							notice: Option.some(refusalText("room-unavailable")),
						})
					: settled
			}
		}
	},
	ReceivedMalformedFrame: ($, { epoch }) =>
		$.model.connection.kind !== "open" || $.model.connection.epoch !== epoch
			? $.model
			: error($, "The room sent a frame this page cannot read. Reload to continue."),
	SentFrame: $ => $.model,
	FailedSend: ($, { id, reason }) => {
		const sendText =
			reason === "encode"
				? "This page could not encode that action, so it was not sent. Reload the page."
				: notSentText

		if (reply($.model, Option.some(id)))
			return error($.evolve({ pending: Option.none() }), sendText)

		// A drop processed first already abandoned this action; its failed send still proves the
		// room never saw it, so say so. An older action's late failure is not news.
		return id === $.model.nextId - 1 ? error($, sendText) : $.model
	},
	TimedOutReply: ($, { id }) => {
		const { model } = $

		if (!reply(model, Option.some(id))) return model

		// A socket that stays silent is treated as half-open. The next view decides what applied.
		return model.connection.kind === "open"
			? wait(
					$,
					model.connection.attempt + 1,
					"The room did not answer within 10 seconds. Reconnecting; your last action may not have applied.",
				)
			: $.evolve({ pending: Option.none() })
	},
	AttemptedTurn: ($, { attempt }) => submit($, attempt),
	AttemptedPlacement: ($, { attempt }) => submit($, attempt.attempt),
	SelectedTarget: ($, { attempt }) => $.evolve({ selectedAttempt: attempt }),
	SelectedBuildKind: ($, { kind }) => $.evolve({ buildKind: kind, selectedAttempt: Option.none() }),
	ToggledTopology: ($, { isChecked }) => $.evolve({ isTopologyVisible: isChecked }),
	FailedBoardRendering: ($, { message }) => $.evolve({ renderError: Option.some(message) }),
	FinishedBoardAnimation: ($, { id }) =>
		$.evolve({ animationRequests: Array.filter(request => request.id !== id) }),
})
