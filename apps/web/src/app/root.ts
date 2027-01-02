import type * as HttpClientError from "effect/http/HttpClientError"
import { Clipboard } from "@effect/platform-browser"
import {
	Dice,
	SeatId,
	type PlayerView,
	type SetupAttempt,
	type SetupRejection,
	type TurnAttempt,
	type TurnRejection,
} from "@settle/game-engine"
import {
	chosenPart,
	ClientMessage,
	guestNameIn,
	MessageId,
	type Rejection,
	inactiveClose,
	movedClose,
	removedClose,
	RoomCode,
	RoomsApi,
	RoomSettings,
	RoomSnapshot,
	type RoomStage,
} from "@settle/protocol"
import { Array, type Cause, Duration, Effect, Match, Option, Layer, Result, Schema } from "effect"
import { HttpClient } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Command, Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { cuesForChange } from "../audio/cues"
import { audioCommands, PlaySounds, SetSound, StopSound, TryVolume } from "../audio/player"
import {
	isAudible,
	louder,
	quieter,
	setVolume,
	SoundSettings,
	standardSound,
	unmuted,
} from "../audio/settings"
import {
	isNewer,
	RoomSocket,
	roomSocketLayer,
	sendMessage,
	socketUrl,
	type ConnectionRequest,
} from "../connections/room"
import { displayCommands, SetScale } from "../display/display"
import { ScaleChoice, ScaleStep, standardScale } from "../display/settings"
import { colorNameOf, listed, namesOf, shortNamesOf } from "../lib/wording"
import { CornerControl } from "./corner"
import { Flight, flightsOf, isAward } from "./events/flights"
import {
	absenceLines,
	appendLog,
	describeChange,
	line,
	LogEntry,
	offerOf,
	placedKeys,
	rollOf,
	waitsOnViewer,
} from "./events/log"
import { Harvest, harvestOf, newsOf, quietNews, ShowNews, showNewsLayer } from "./events/news"
import { problemText } from "./guest-name"
import { BuildKind, Message, SliderSetting } from "./message"
import {
	ActionPanel,
	BoardTargets,
	DiscardHand,
	focusInSight,
	focusOn,
	PieceButton,
	StatusBanner,
	RollButton,
	TradeAnswer,
	TradeClose,
	TurnStatus,
	VictimButton,
} from "./refs"

export { waitsOnViewer } from "./events/log"

const UiFields = {
	placementError: Schema.Option(Schema.String),
	/** The piece the player chose to build, whose legal places the board shows. Any newer view clears it. */
	buildKind: Schema.Option(BuildKind),
	/** The place a finger picked, by its target id, until a second tap builds there. Any newer view clears it. */
	tapped: Schema.Option(Schema.String),
	/** The latest roll this tab has seen. Views drop the dice when the turn passes. */
	lastRoll: Schema.Option(Dice),
	/** The keys of the pieces put down while this tab watched. Those it found on the board just stand there. */
	placed: Schema.Array(Schema.String),
	log: Schema.Array(LogEntry),
	/** What the latest roll paid. It stands until the next, so a quick turn does not cut short what each seat reads. */
	harvest: Schema.Option(Harvest),
	/** The cards in the air. Each leaves the list as it lands. */
	flights: Schema.Array(Flight),
	/** Whether the log is open to read. */
	gameLogOpen: Schema.Boolean,
	/** Whether the log stays open while the player does something else. */
	gameLogPinned: Schema.Boolean,
	/** Whether the keyboard is on the log's lines, which then scroll by the arrow keys. */
	gameLogFocused: Schema.Boolean,
	/** Whether the volume is open to change. */
	soundOpen: Schema.Boolean,
	/** Whether the size of the interface is open to change. */
	scaleOpen: Schema.Boolean,
	/** The corner control whose name shows. */
	cornerTip: Schema.Option(CornerControl),
	/** Whether the final score lies over the table. The player may put it aside to see the board. */
	scoreOpen: Schema.Boolean,
}

const initialUi = {
	placementError: Option.none(),
	buildKind: Option.none(),
	tapped: Option.none(),
	lastRoll: Option.none(),
	placed: [],
	log: [],
	harvest: Option.none(),
	flights: [],
	gameLogOpen: false,
	gameLogPinned: false,
	gameLogFocused: false,
	soundOpen: false,
	scaleOpen: false,
	cornerTip: Option.none(),
	scoreOpen: true,
} as const

/** The room socket's state as this browser sees it. */
export const Connection = Schema.Union([
	/** No socket: no room yet, or this browser holds no seat in it. */
	Schema.Struct({ kind: Schema.Literal("idle") }),
	Schema.Struct({
		kind: Schema.Literal("connecting"),
		epoch: Schema.Int,
		attempt: Schema.Int,
	}),
	/**
	 * The socket failed before this browser knew of a seat, as after a reload, and a probe asks
	 * the room whether it holds one. `attempt` counts the failures so far.
	 */
	Schema.Struct({ kind: Schema.Literal("checking"), attempt: Schema.Int }),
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
	 * opening the invite link again can seat it. `inactive`: the player went
	 * idle, so the room disconnected them, and a bot plays the seat while any player is connected; Join again takes it back.
	 * `moved`: the player's account took the seat over from another browser; Play here takes it back.
	 */
	Schema.Struct({
		kind: Schema.Literal("stopped"),
		reason: Schema.Literals([
			"seat-unknown",
			"seat-mismatch",
			"socket-refused",
			"removed",
			"inactive",
			"moved",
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
	 * Whether a create, claim, probe, or move to the next room awaits its reply. At most one is in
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
	held: Schema.Option(RoomSnapshot),
	nextId: MessageId,
	/** The submit awaiting `Accepted` or `Rejected`. Controls stay disabled until it resolves. */
	pending: Schema.Option(MessageId),
	/** The last start the host asked for. While it is `pending`, the rules stay as they were asked for. */
	starting: Schema.Option(MessageId),
	/** The settings the host chose, until the room has them. The page shows them at once, and a start carries them. */
	settingsDraft: Schema.Option(RoomSettings),
	/**
	 * The settings on their way to the room, which shows them to everyone else. They are never
	 * `pending`: nothing the host does waits for the answer but the next settings.
	 */
	sharing: Schema.Option(Schema.Struct({ id: MessageId, settings: RoomSettings })),
	/** The value under each finger the host has on a slider, which is no choice until they let go of it. */
	sliding: Schema.Array(Schema.Struct({ setting: SliderSetting, value: Schema.Int })),
	/** The sliders whose touch was cancelled, and which may still report moves and a release of it. */
	cancelled: Schema.Array(SliderSetting),
	/** Room-level status: connection loss, refusals, and copy results. */
	notice: Schema.Option(Schema.String),
	/**
	 * Socket attempts in a row that failed before opening, and whether a probe
	 * claim since the last open returned this browser's own seat.
	 */
	refusals: Schema.Struct({ unopened: Schema.Int, confirmed: Schema.Boolean }),
	/** How loud this browser plays the sound effects. */
	sound: SoundSettings,
	/** How large the player wants the interface. */
	scale: ScaleChoice,
	/** The steps the window has room for, smallest first. */
	fitting: Schema.Array(ScaleStep),
	/** The way from a finished game to the next: whether its room is there, and what kept this tab out. */
	nextRoom: Schema.Struct({ ready: Schema.Boolean, problem: Schema.Option(Schema.String) }),
	/** Whether this tab came from a finished game and waits for its first view of the next room. */
	arriving: Schema.Boolean,
	/** What a guest in the lobby typed as their new name, while they change it. */
	renaming: Schema.Option(
		Schema.Struct({ text: Schema.String, problem: Schema.Option(Schema.String) }),
	),
})

export type AppModel = typeof AppModel.Type

const host: SeatId = "A"

const noNextRoom = { ready: false, problem: Option.none() } as const

const noRefusals = { unopened: 0, confirmed: false }

/** The host chooses nothing. The page shows the settings the room last sent. */
const noChoice = { settingsDraft: Option.none(), sharing: Option.none() } as const

/** The same for a tab that lost its socket, where no slider moves any more. */
const noSettings = { ...noChoice, sliding: [], cancelled: [] } as const

type SettingsInHand = {
	readonly model: Pick<AppModel, "settingsDraft" | "sliding">
	/** The settings of the last view. */
	readonly room: RoomSettings
}

/** The settings the host chose, whether or not the room has them yet. */
const chosenSettings = ({ model, room }: SettingsInHand): RoomSettings =>
	Option.getOrElse(model.settingsDraft, () => room)

/** The settings the page shows: the chosen ones, with the value under each finger. */
export const shownSettings = ({ model, room }: SettingsInHand): RoomSettings =>
	Array.reduce(model.sliding, chosenSettings({ model, room }), (settings, { setting, value }) => ({
		...settings,
		[setting]: value,
	}))

type InitAppInput = {
	readonly origin: string
	readonly code: Option.Option<RoomCode>
}

export const initApp = ({ origin, code }: InitAppInput): AppModel => ({
	...initialUi,
	origin,
	code,
	requesting: false,
	connection: Option.isSome(code) ? { kind: "connecting", epoch: 1, attempt: 0 } : { kind: "idle" },
	epoch: Option.isSome(code) ? 1 : 0,
	joining: Option.isSome(code) ? "asked" : "none",
	seat: Option.none(),
	held: Option.none(),
	nextId: 1,
	starting: Option.none(),
	pending: Option.none(),
	...noSettings,
	notice: Option.none(),
	refusals: noRefusals,
	sound: standardSound,
	scale: standardScale,
	fitting: [],
	nextRoom: noNextRoom,
	arriving: false,
	renaming: Option.none(),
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
	Option.flatMap(model.held, snapshot =>
		snapshot.stage.kind === "playing" ? Option.some(snapshot.stage.view) : Option.none(),
	)

const reconnectDelay = (attempt: number) =>
	Duration.millis(Math.min(500 * 2 ** (attempt - 1), 8000))

/** After this many failed connects in a row, the banner also offers to join again. */
export const joinOfferAttempts = 3

/**
 * After this many socket attempts in a row fail before opening, a tab that
 * knows its seat sends one claim to learn why: a browser cannot read the
 * upgrade's HTTP status. A tab that knows of no seat asks after each failure.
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
		Match.whenOr("ambiguous-seat", "no-seat", () => Option.some("join" as const)),
		Match.whenOr("no-room", "started", "seat-taken", () => Option.some("leave" as const)),
		Match.whenOr("forbidden-origin", "malformed", "not-found", "room-exists", () =>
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

/** Shown when the room disconnected this browser because its player went idle. */
export const inactiveText =
	"You were disconnected for inactivity. While another player is connected, a bot plays your seat; otherwise the game waits for you. Join again to take it back."

/** Shown when the player went on from another browser. */
export const movedText = "You joined this room from another browser, so this one stopped."

/** Whether the player's account took this browser's seat over. Only Play here takes it back. */
export const isMoved = (connection: Connection) =>
	connection.kind === "stopped" && connection.reason === "moved"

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

const ClaimArgs = Schema.Struct({ origin: Schema.String, code: RoomCode })

/** One claim: the seat the room assigned, or why it gave none. A `probe` never takes a seat. */
const claim = ({ origin, code }: typeof ClaimArgs.Type, probe: boolean) =>
	Effect.gen(function* () {
		const rooms = yield* roomsClient(origin)
		const claimed = yield* rooms.claim({ params: { code }, payload: { probe } })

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
 * see {@link probeAfter}. Its own Command, so the buttons never say "Joining…"
 * for it.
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

/** Takes this browser's seat on to the room of the next game, which the host's own call creates. */
export class EnterNextRoom extends Command.Service<EnterNextRoom>()("rooms/EnterNextRoom", {
	args: { origin: Schema.String, code: RoomCode },
	success: Message,
}) {}

export const enterNextRoomLayer = EnterNextRoom.toLayer(
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		return ({ origin, code }) =>
			Effect.gen(function* () {
				const rooms = yield* roomsClient(origin)
				const next = yield* rooms.next({ params: { code } })

				return Message.EnteredNextRoom(next)
			}).pipe(
				Effect.timeout(requestTimeout),
				Effect.catch(error =>
					Effect.succeed(Message.RefusedNextRoom({ reason: requestFailure(error) })),
				),
				Effect.catchDefect(() =>
					Effect.succeed(Message.RefusedNextRoom({ reason: "client-error" })),
				),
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

/** The Layers the app's Commands run with, given the platform's HttpClient, Clipboard, WebSocket, AudioPlayer and Toaster. */
export const appCommands = Layer.mergeAll(
	createRoomLayer,
	claimSeatLayer,
	probeSeatLayer,
	enterNextRoomLayer,
	sendFrameLayer,
	copyInviteLayer,
	audioCommands,
	displayCommands,
	showNewsLayer,
).pipe(Layer.provideMerge(roomSocketLayer))

/**
 * The root component's definition. `updateApp` below is typed against it,
 * and `application.ts` finishes it with the view, which imports this module.
 */
export const AppDef = Html.component({
	name: "App",
	props: Schema.Struct({
		origin: Schema.String,
		code: Schema.Option(RoomCode),
		sound: SoundSettings,
		scale: ScaleChoice,
		/** What Better Auth called the failure of the sign-in that led back here, if one did. */
		signInError: Schema.Option(Schema.String),
	}),
	model: AppModel,
	message: Message,
})

/** A step of the root's update: `$` itself, or what one of its methods returned. */
type Next = Component.Step<AppModel, Message, never>

const refusalText = (reason: string) =>
	Match.value(reason).pipe(
		Match.when("no-room", () => "This room does not exist. Check the invite link."),
		Match.when("started", () => "This game has started, so its seats are closed."),
		Match.when("no-seat", () => "This browser no longer has a seat in this room."),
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

const movedOnText = "The game moved on before that move arrived. Try again."

/** Why the room refused a move. Most refusals answer a move made on an older view. */
const refusedMove = ({ kind }: SetupRejection | TurnRejection) => {
	switch (kind) {
		case "unaffordable":
			return "You do not have the cards for that."
		case "piece-supply":
			return "You have no pieces of that kind left."
		case "bank-shortage":
			return "The bank does not have enough cards for that."
		case "deck-empty":
			return "There are no development cards left to buy."
		case "distance":
		case "adjacent-settlement":
			return "A settlement must be two roads away from any other."
		case "disconnected":
		case "unrelated-road":
			return "That does not touch your roads."
		case "occupied-edge":
		case "occupied-vertex":
			return "That place is already taken."
		case "invalid-discard":
			return "Those are not the cards you must discard."
		case "invalid-trade":
		case "same-resource":
			return "Both sides of a trade must give something different."
		case "complete":
		case "stale":
		case "stale-token":
		case "wrong-phase":
		case "negotiation-busy":
		case "no-active-negotiation":
			return movedOnText
		case "wrong-seat":
			return "That was not your move to make."
		default:
			return "The room did not accept that move."
	}
}

/** What the room this tab holds calls `seat`, which a tab that never had a view cannot tell. */
const heldName = ({ held }: AppModel, seat: SeatId) =>
	Option.match(held, { onNone: () => "a seat", onSome: snapshot => namesOf(snapshot)(seat) })

const rejectionText = (reason: Rejection, held: AppModel["held"]) =>
	Match.value(reason).pipe(
		Match.discriminatorsExhaustive("kind")({
			setup: ({ reason }) => refusedMove(reason),
			turn: ({ reason }) => refusedMove(reason),
			"wrong-seat": () => "That was not your move to make.",
			"not-host": () =>
				Option.match(held, {
					onNone: () => "Only the host can do that.",
					onSome: snapshot => `Only ${namesOf(snapshot)(host)}, the host, can do that.`,
				}),
			"not-removable": () => "Only another taken seat can be removed.",
			"not-guest": () => "You go by your account's name.",
			full: () => "Every seat in this room is taken, so no bot can join.",
			roster: () =>
				Option.match(held, {
					onNone: () => "Three seats must be taken before the game can start.",
					onSome: ({ colors }) =>
						`${listed(Array.map(["A", "B", "C"] as const, seat => colorNameOf(colors[seat])))} must be taken before the game can start.`,
				}),
			"wrong-phase": () => movedOnText,
			malformed: () => "The room could not read that message.",
			"too-large": () => "That message was too large for the room.",
			"room-unavailable": () => "This room is unavailable right now. Try again later.",
			absent: () => "You were inactive, so you are away. Join again to take your seat back.",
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
		connection: { kind: "connecting", epoch: step.model.epoch + 1, attempt },
	})

/** Takes the seat a claim returned. A view held for a seat this browser lost no longer applies. */
const seated = (step: Next, seat: SeatId) =>
	step.evolve({
		requesting: false,
		seat: Option.some(seat),
		held: Option.filter(snapshot => snapshot.stage.viewer === seat),
		refusals: noRefusals,
	})

/**
 * The notice for a socket that dropped. An action still awaiting its reply is
 * abandoned, never resent; the notice says so beside the lost connection.
 */
const lostText = (model: AppModel) =>
	Option.isSome(model.pending) || Option.isSome(model.sharing)
		? "Connection lost. Reconnecting. Your last action got no reply and will not be resent; the board will show whether it applied."
		: "Connection lost. Reconnecting."

/** Drops the socket and retries after a backoff. A pending action is abandoned, never resent. */
const wait = (step: Next, attempt: number, notice: string) =>
	step
		.evolve({
			connection: { kind: "waiting", epoch: step.model.epoch, attempt },
			pending: Option.none(),
			...noSettings,
			notice: Option.some(notice),
		})
		.run(WaitToReconnect.make({ epoch: step.model.epoch, attempt }))

/** The retry notice for a socket that failed before opening. */
const unreachable = (attempt: number) =>
	attempt >= joinOfferAttempts
		? `Could not connect (attempt ${attempt}). The server may be down, or this browser's seat cookie is gone. Keep waiting, or join again to take an open seat.`
		: `Could not reach the room. Retrying (attempt ${attempt}).`

const failedAttempts = (connection: Connection) =>
	connection.kind === "open" ||
	connection.kind === "waiting" ||
	connection.kind === "connecting" ||
	connection.kind === "checking"
		? connection.attempt
		: 0

/** Whether the banner offers to join again: the seat may be gone, or the room never accepted it. */
export const offersJoin = (model: AppModel) =>
	Option.isSome(model.code) &&
	(isInactive(model.connection) ||
		isMoved(model.connection) ||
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

const settingsEqual = Schema.toEquivalence(RoomSettings)

/** Whether this tab's player may change the settings now. Not once they asked to start by them. */
export const mayConfigure = ({ connection, held, pending, starting }: AppModel) =>
	connection.kind === "open" &&
	!Option.exists(pending, id => Option.contains(starting, id)) &&
	Option.exists(held, ({ stage }) => stage.kind === "lobby" && stage.viewer === host)

/**
 * Sends the room the settings the host chose, unless it has them, for the others to see. One
 * request at a time: a choice made meanwhile goes out with the answer, so a held key sends few.
 */
const share = (step: Next) => {
	const { settingsDraft, sharing, held, nextId: id } = step.model

	if (Option.isNone(settingsDraft) || Option.isSome(sharing) || !mayConfigure(step.model))
		return step
	const settings = settingsDraft.value

	return Option.exists(held, held => settingsEqual(held.settings, settings))
		? step.evolve(noChoice)
		: step
				.evolve({ nextId: id + 1, sharing: Option.some({ id, settings }) })
				.run(
					SendFrame.make({ message: { kind: "configure", id, settings } }),
					AwaitReply.make({ id }),
				)
}

/** Changes the settings the host chose. A value still under their finger is no part of them. */
const choose = (step: Next, change: (chosen: RoomSettings) => RoomSettings) =>
	Option.match(step.model.held, {
		onNone: () => step,
		onSome: ({ settings }) =>
			mayConfigure(step.model)
				? share(
						step.evolve({
							placementError: Option.none(),
							settingsDraft: Option.some(
								change(chosenSettings({ model: step.model, room: settings })),
							),
						}),
					)
				: step,
	})

/** Listens to a slider again, whose cancelled touch is over. */
const again = (step: Next, setting: SliderSetting) =>
	step.evolve({ cancelled: Array.filter(other => other !== setting) })

/** The sliders the host still has a finger on, once they let go of `setting`. */
const without = (sliding: AppModel["sliding"], setting: SliderSetting) =>
	Array.filter(sliding, slider => slider.setting !== setting)

/** Stops a tab whose seat went on in another browser. The board stays; its clocks no longer apply. */
const moved = (step: Next) => {
	const stopped = step.evolve({
		connection: { kind: "stopped", reason: "moved" },
		held: Option.map(held => ({ ...held, clocks: [] })),
		pending: Option.none(),
		...noSettings,
		placementError: Option.none(),
		notice: Option.some(
			Option.isSome(step.model.pending)
				? `${movedText} Your last action was not applied.`
				: movedText,
		),
	})

	return hadViewerClock(step.model.held)
		? stopped.run(StopSound.make({ sound: "timer-ending" }))
		: stopped
}

const error = (step: Next, text: string) => step.evolve({ placementError: Option.some(text) })

/** Shown when the tab is back after a drop, until the new socket has held for {@link stableAfter}. */
export const connectedText = "Connected to the room."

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

const focusFor = (stage: RoomStage) => {
	if (stage.kind === "lobby") return focusOn(StatusBanner)

	if (stage.kind === "setup")
		return stage.view.progress.kind === "waiting" ? focusOn(TurnStatus) : focusOn(BoardTargets)

	switch (stage.view.turn.kind) {
		case "actions":
			return focusOn(ActionPanel)
		case "offering":
			return Option.match(Array.head(stage.view.turn.confirmations), {
				onNone: () => focusOn(TurnStatus),
				onSome: ({ partner }) => focusInSight(TradeAnswer.at(partner)),
			})
		case "responding":
			return stage.view.turn.current.kind === "pending"
				? focusInSight(TradeClose.at("recipient"))
				: focusOn(ActionPanel)
		case "awaiting-roll":
			return focusOn(RollButton)
		case "discarding":
			return focusOn(DiscardHand)
		case "free-roads":
		case "moving-robber":
			return focusOn(BoardTargets)
		case "choosing-victim":
			return focusOn(VictimButton.at(0))
		default:
			return focusOn(TurnStatus)
	}
}

/** Whether the held snapshot had a running clock for its viewer, so `timer-ending` may be playing. */
const hadViewerClock = (held: Option.Option<RoomSnapshot>) =>
	Option.exists(held, ({ clocks, stage }) =>
		Array.some(
			clocks,
			({ seats, timer }) => timer.kind === "running" && Array.contains(seats, stage.viewer),
		),
	)

/** Replaces the held snapshot and drops the piece chosen on the one it replaces. */
const receive = (step: Next, snapshot: RoomSnapshot) => {
	const model = step.model
	const viewer = snapshot.stage.viewer

	// A snapshot for another seat is never shown. The socket is dropped and the player decides.
	if (Option.isSome(model.seat) && model.seat.value !== viewer)
		return step.evolve({
			connection: { kind: "stopped", reason: "seat-mismatch" },
			pending: Option.none(),
			...noSettings,
			notice: Option.some(
				`The room sent ${colorNameOf(snapshot.colors[viewer])}'s view, but this browser plays ${colorNameOf(snapshot.colors[model.seat.value])}. It was not shown. Reload the room to start over.`,
			),
		})

	const wasAbsent = Option.match(model.held, { onNone: () => [], onSome: held => held.absent })
	const names = shortNamesOf(snapshot)
	const absence = absenceLines({ before: wasAbsent, after: snapshot.absent })

	const hadTimer = hadViewerClock(model.held)

	if (!isNewer({ held: model.held, incoming: snapshot })) {
		// The room rearms clocks without a new version when it retries a move it could not make, or a
		// seat joins again; the held snapshot keeps its state and takes the new
		// clocks and absent seats. Nor has a block one: it takes an open offer from this seat's own
		// view, or gives it back.
		if (
			!Option.exists(
				model.held,
				held =>
					!isNewer({ held: Option.some(snapshot), incoming: held }) && !sameStatus(held, snapshot),
			)
		)
			return step

		const clockReset = Option.exists(model.held, held => !sameClocks(held.clocks, snapshot.clocks))

		const asked =
			Option.exists(model.held, ({ stage }) => !waitsOnViewer(stage)) &&
			waitsOnViewer(snapshot.stage)

		const updated = step.evolve({
			held: Option.map(held => ({
				...held,
				stage: snapshot.stage,
				// A clock that was not set anew goes on where the page has it.
				clocks: clockReset ? snapshot.clocks : held.clocks,
				absent: snapshot.absent,
				blocked: snapshot.blocked,
			})),
			log: appendLog(absence),
		})

		const quiet = quietNews({
			stage: snapshot.stage,
			wasAbsent,
			absent: snapshot.absent,
			names,
		})

		return updated.run(
			...(asked ? [focusFor(snapshot.stage)] : []),
			...(hadTimer && clockReset ? [StopSound.make({ sound: "timer-ending" })] : []),
			...Option.match(quiet, {
				onNone: () => [],
				// The move that made this version may have news of its own, under the version alone.
				onSome: item => [
					ShowNews.make({
						id: `news-${snapshot.version}-${item.seat}`,
						news: item,
						color: snapshot.colors[item.seat],
					}),
				],
			}),
		)
	}

	const before = Option.map(model.held, held => held.stage)

	const action =
		snapshot.stage.kind === "playing" &&
		Option.exists(model.held, held => held.version + 1 === snapshot.version)
			? snapshot.stage.action
			: Option.none()

	// A pushed snapshot takes focus only when it hands this seat a decision its held snapshot did not.
	// While this tab's own action awaits its answer, `Accepted` moves focus instead.
	const decided =
		Option.isNone(model.pending) &&
		Option.exists(before, stage => !waitsOnViewer(stage)) &&
		waitsOnViewer(snapshot.stage)

	const cues = cuesForChange({ before, after: snapshot.stage, action })
	const change = { before, after: snapshot.stage, action, absent: snapshot.absent }

	const news = newsOf({ ...change, wasAbsent, names })

	const next = step.evolve({
		seat: Option.some(viewer),
		held: Option.some(snapshot),
		arriving: false,
		settingsDraft: Option.filter(
			settings =>
				snapshot.stage.kind === "lobby" &&
				(!settingsEqual(settings, snapshot.settings) ||
					// Other settings are still on their way, and would undo this choice.
					Option.exists(model.sharing, sent => !settingsEqual(sent.settings, settings))),
		),
		sharing: Option.filter(() => snapshot.stage.kind === "lobby"),
		sliding: sliding => (snapshot.stage.kind === "lobby" ? sliding : []),
		// The names stand once the game starts.
		renaming: Option.filter(() => snapshot.stage.kind === "lobby"),
		buildKind: Option.none(),
		tapped: Option.none(),
		lastRoll: lastRoll =>
			snapshot.stage.kind === "playing"
				? rollOf(snapshot.stage.view).pipe(
						Option.map(({ dice }) => dice),
						Option.orElse(() => lastRoll),
					)
				: lastRoll,
		harvest: harvest =>
			Option.orElse(harvestOf({ ...change, names }, snapshot.version), () => harvest),
		// A first view says where every card is, so none is on its way.
		flights: flights =>
			Option.isNone(before)
				? []
				: [...flights, ...flightsOf({ ...change, version: snapshot.version })],
		placed: placed =>
			Option.match(before, {
				onNone: () => [],
				onSome: old => [...placed, ...placedKeys({ before: old, after: snapshot.stage })],
			}),
		placementError: Option.none(),
		// What the lobby had to say, such as a copied invite, ends with it.
		notice: notice =>
			snapshot.stage.kind !== "lobby" && Option.exists(before, stage => stage.kind === "lobby")
				? Option.none()
				: notice,
		log: appendLog(
			Option.isNone(before) && snapshot.stage.kind !== "lobby"
				? // A first snapshot after a load is adopted as it stands; diffing it against an empty
					// board would list every piece already placed as if it had just been placed.
					[line("You rejoined the game")]
				: [...absence, ...describeChange(change)],
		),
	})

	return next.run(
		// The final score, which had the focus, is gone once the next room shows.
		...(decided || model.arriving ? [focusFor(snapshot.stage)] : []),
		...(hadTimer ? [StopSound.make({ sound: "timer-ending" })] : []),
		...(cues.length > 0 ? [PlaySounds.make({ sounds: cues })] : []),
		...Option.match(news, {
			onNone: () => [],
			onSome: item => [
				ShowNews.make({
					id: `news-${snapshot.version}`,
					news: item,
					color: snapshot.colors[item.seat],
				}),
			],
		}),
	)
}

/** Whether this tab's player may go on to the next game: the host always, the others once it has a room. */
export const mayPlayAgain = ({ held, nextRoom }: AppModel) =>
	Option.exists(
		held,
		({ stage }) =>
			stage.kind === "playing" &&
			Option.isSome(stage.view.winner) &&
			(nextRoom.ready || stage.viewer === host),
	)

/** Goes on to the next game. What was wrong last time stands until the answer, unless the player asked. */
const enterNext = (step: Next) =>
	Option.isNone(step.model.code) || step.model.requesting || !mayPlayAgain(step.model)
		? step
		: step
				.evolve({ requesting: true })
				.run(EnterNextRoom.make({ origin: step.model.origin, code: step.model.code.value }))

const clocksEqual = Schema.toEquivalence(RoomSnapshot.fields.clocks)

/** Whether the clocks run out when they did before. The time left is always less by the next view. */
const sameClocks = (held: RoomSnapshot["clocks"], incoming: RoomSnapshot["clocks"]) => {
	const settled = Array.map(({ timer, ...clock }: RoomSnapshot["clocks"][number]) => ({
		...clock,
		timer: timer.kind === "running" ? { ...timer, left: 0 } : timer,
	}))

	return clocksEqual(settled(held), settled(incoming))
}

const absentEqual = Schema.toEquivalence(RoomSnapshot.fields.absent)

const blockedEqual = Schema.toEquivalence(RoomSnapshot.fields.blocked)

/** What a snapshot carries beside its game state: the clocks, the absent seats and the blocked ones. */
const sameStatus = (held: RoomSnapshot, incoming: RoomSnapshot) =>
	sameClocks(held.clocks, incoming.clocks) &&
	absentEqual(held.absent, incoming.absent) &&
	blockedEqual(held.blocked, incoming.blocked)

const reply = (model: AppModel, id: Option.Option<number>) =>
	Option.isSome(id) && Option.exists(model.pending, pending => pending === id.value)

/** Whether `id` is the request that shares the host's settings. */
const shares = (model: AppModel, id: Option.Option<number>) =>
	Option.isSome(id) && Option.exists(model.sharing, sent => sent.id === id.value)

/** Plays one sound at the volume now, if there is anything to hear. */
const audition = (sound: SoundSettings) => (isAudible(sound) ? [TryVolume.make()] : [])

/** Plays by the sound settings one key or press chose, keeps them, and lets the player hear them. */
const chooseSound = (step: Next, sound: SoundSettings) =>
	step.evolve({ sound }).run(SetSound.make({ settings: sound }), ...audition(sound))

/** What the seat of this tab's player is called now, without the number. */
const ownName = ({ held }: AppModel) =>
	held.pipe(
		Option.flatMap(({ profiles, stage }) =>
			Array.findFirst(profiles, ({ seat }) => seat === stage.viewer),
		),
		Option.map(({ name }) => chosenPart(name)),
		Option.getOrElse(() => ""),
	)

/** The root's update: one handler per message, each returning the next Model or a step. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Effect UI calls an update with its `$` and message.
export const updateApp = AppDef.update({
	ToggledRename: ($, { open }) =>
		// The slip reports again once it has opened, by when the player may have typed.
		open && Option.isSome($.model.renaming)
			? $.model
			: $.evolve({
					renaming: open
						? Option.some({ text: ownName($.model), problem: Option.none() })
						: Option.none(),
				}),
	TypedRename: ($, { text }) =>
		$.evolve({ renaming: Option.map(() => ({ text, problem: Option.none() })) }),
	SubmittedRename: $ => {
		const { renaming, connection, nextId } = $.model

		if (Option.isNone(renaming)) return $.model

		const refuse = (problem: string) =>
			$.evolve({ renaming: Option.map(slip => ({ ...slip, problem: Option.some(problem) })) })

		return Result.match(guestNameIn(renaming.value.text), {
			onFailure: problem => refuse(problemText(problem)),
			onSuccess: name => {
				if (name === ownName($.model)) return $.evolve({ renaming: Option.none() })

				if (connection.kind !== "open") return refuse(notConnectedText)

				// Nothing waits for its answer: the next view shows the name.
				return $.evolve({
					nextId: nextId + 1,
					placementError: Option.none(),
					renaming: Option.none(),
				}).run(SendFrame.make({ message: { kind: "rename", id: nextId, name } }))
			},
		})
	},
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
				model.connection.kind === "idle" || isMoved(model.connection)
					? model.connection
					: { kind: "stopped", reason: "seat-unknown" },
			requesting: true,
			notice: Option.none(),
		}).run(ClaimSeat.make({ origin: model.origin, code: model.code.value }))
	},
	ClaimedSeat: ($, { seat }) =>
		// Join again carries the join marker.
		$.model.requesting ? connect(seated($, seat), 0, true) : $.model,
	RefusedClaim: ($, { reason }) =>
		$.model.requesting
			? $.evolve({ requesting: false, notice: Option.some(refusalText(reason)) })
			: $.model,
	ProbedSeat: ($, { seat }) => {
		const { model } = $

		if (!model.requesting) return model

		// This browser had a seat all along, and only its first socket failed.
		if (model.connection.kind === "checking") return connect(seated($, seat), 0)

		if (Option.contains(model.seat, seat))
			// The room still maps this browser's cookie to its seat, so the socket is refused for
			// another reason. Keep retrying; after {@link probeAfter} more failures, stop.
			return wait(
				$.evolve({ requesting: false, refusals: { unopened: 0, confirmed: true } }),
				failedAttempts(model.connection),
				`The room still holds ${heldName(model, seat)} for this browser but did not open its connection. Retrying (attempt ${failedAttempts(model.connection)}).`,
			)

		// Another tab of this browser may have joined a different seat since; say so. The probe
		// is not a join: its socket carries the marker only if the player's own join has not opened.
		return connect(
			seated($, seat).evolve({
				notice: Option.some(
					`The room no longer knew this browser's seat, so this browser now plays ${Option.match(model.held, { onNone: () => "another", onSome: ({ colors }) => colorNameOf(colors[seat]) })}.`,
				),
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

		// The room answered that this browser holds no seat, so it must join.
		if (
			model.connection.kind === "checking" &&
			(reason === "moved" || Option.isSome(refusalControl(reason)))
		)
			return settled.evolve({ connection: { kind: "idle" } })

		// The other browser took the seat while this one was offline.
		if (reason === "moved") return moved(settled)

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
	ClickedPlayAgain: $ =>
		enterNext($.evolve({ nextRoom: next => ({ ...next, problem: Option.none() }) })),
	EnteredNextRoom: ($, { code, seat }) =>
		!$.model.requesting
			? $.model
			: connect(
					$.evolve({
						...initialUi,
						code: Option.some(code),
						seat: Option.some(seat),
						requesting: false,
						held: Option.none(),
						pending: Option.none(),
						...noSettings,
						notice: Option.none(),
						refusals: noRefusals,
						joining: "none",
						nextRoom: noNextRoom,
						arriving: true,
					}),
					0,
				).run(ReplaceUrl.make({ url: `/r/${code}` })),
	RefusedNextRoom: ($, { reason }) => {
		const { requesting, nextRoom, connection, scoreOpen } = $.model

		if (!requesting) return $.model
		const failed = nextRoom.ready ? "Could not join the new room." : "Could not open a new room."

		const why =
			reason === "no-room"
				? "It is no longer open."
				: reason === "moved"
					? "You are playing there from another browser."
					: refusalText(reason)

		const settled = $.evolve({
			requesting: false,
			nextRoom: { ...nextRoom, problem: Option.some(`${failed} ${why}`) },
			// The final score says so, and has the button to try again. The room's word of the next game
			// comes with every view, so a player who read this and looks at the board is left there.
			scoreOpen: scoreOpen || Option.isNone(nextRoom.problem),
		})

		// A retry that came due during the request was passed over.
		return connection.kind === "waiting" ? connect(settled, connection.attempt) : settled
	},
	ClickedStart: $ => {
		const { pending, connection, held, sliding } = $.model

		if (Option.isSome(pending) || connection.kind !== "open" || Option.isNone(held)) return $.model
		const { stage, settings } = held.value

		if (stage.kind !== "lobby" || stage.viewer !== host) return $.model

		// Another finger pressed Start: the page shows a value that is no choice yet.
		if (sliding.length > 0) return error($, "Let go of the slider first, then start.")

		return send($.evolve({ notice: Option.none(), starting: Option.some($.model.nextId) }), id => ({
			kind: "start",
			id,
			settings: chosenSettings({ model: $.model, room: settings }),
		}))
	},
	ClickedRemove: ($, { seat }) =>
		Option.isSome($.model.pending) ||
		$.model.connection.kind !== "open" ||
		seat === host ||
		!Option.exists(
			$.model.held,
			snapshot =>
				snapshot.stage.kind === "lobby" &&
				snapshot.stage.viewer === host &&
				Array.some(snapshot.stage.seats, shown => shown.id === seat && shown.claimed),
		)
			? $.model
			: send($.evolve({ notice: Option.none() }), id => ({ kind: "remove", id, seat })),
	ClickedAddBot: $ =>
		Option.isSome($.model.pending) ||
		$.model.connection.kind !== "open" ||
		!Option.exists(
			$.model.held,
			snapshot =>
				snapshot.stage.kind === "lobby" &&
				snapshot.stage.viewer === host &&
				Array.some(snapshot.stage.seats, shown => !shown.claimed),
		)
			? $.model
			: send($.evolve({ notice: Option.none() }), id => ({ kind: "add-bot", id })),
	MovedSlider: ($, { setting, value }) =>
		mayConfigure($.model) && !$.model.cancelled.includes(setting)
			? $.evolve({ sliding: sliding => [...without(sliding, setting), { setting, value }] })
			: $.model,
	ReleasedSlider: ($, { setting, value }) => {
		if ($.model.cancelled.includes(setting)) return again($, setting)

		return Array.some($.model.sliding, slider => slider.setting === setting)
			? choose($.evolve({ sliding: sliding => without(sliding, setting) }), chosen => ({
					...chosen,
					[setting]: value,
				}))
			: $.model
	},
	SettledSlider: ($, { setting }) => again($, setting),
	CancelledSlider: ($, { setting }) =>
		$.evolve({
			sliding: sliding => without(sliding, setting),
			cancelled: cancelled => [...cancelled, setting],
		}),
	ToggledSetting: ($, { setting, on }) => choose($, chosen => ({ ...chosen, [setting]: on })),
	ChoseSettings: ($, { settings }) => choose($, () => settings),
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
	ToggledSound: ($, { open }) => $.evolve({ soundOpen: open }),
	ShowedTip: ($, { control }) => $.evolve({ cornerTip: Option.some(control) }),
	// The next control's name may show already, and the one before it leaves that alone.
	HidTip: ($, { control }) => $.evolve({ cornerTip: Option.filter(shown => shown !== control) }),
	PressedLouder: $ => chooseSound($, louder($.model.sound)),
	PressedQuieter: $ => chooseSound($, quieter($.model.sound)),
	MovedVolume: ($, { volume }) => {
		const sound = setVolume(volume)

		return $.evolve({ sound }).run(SetSound.make({ settings: sound }))
	},
	ReleasedVolume: $ => $.run(...audition($.model.sound)),
	ToggledMute: ($, { muted }) =>
		chooseSound($, muted ? { ...$.model.sound, muted } : unmuted($.model.sound)),
	ToggledScale: ($, { open }) => $.evolve({ scaleOpen: open }),
	ChoseScale: ($, { choice }) => $.evolve({ scale: choice }).run(SetScale.make({ choice })),
	FittedScale: ($, { step, fits }) => {
		const fitting = Array.filter(ScaleStep.literals, other =>
			other === step ? fits : $.model.fitting.includes(other),
		)

		// The setting leaves with the last of its choices.
		return $.evolve({ fitting, scaleOpen: $.model.scaleOpen && fitting.length > 1 })
	},
	FailedAccount: ($, { text }) => $.evolve({ notice: Option.some(text) }),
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
					? Option.some(connectedText)
					: $.model.notice,
		}).run(ConfirmStable.make({ epoch }))
	},
	HeldConnection: ($, { epoch }) =>
		$.model.connection.kind !== "open" || $.model.connection.epoch !== epoch
			? $.model
			: $.evolve({
					connection: { kind: "open", epoch, attempt: 0 },
					// A connection that held is no longer news.
					notice: Option.filter(text => text !== connectedText),
				}),
	FailedSocket: ($, { epoch }) => {
		const { model } = $

		// A model restored while open (a hot reload) re-acquires its socket; a failure there is a drop.
		if (model.connection.kind === "open" && model.connection.epoch === epoch)
			return wait($, model.connection.attempt + 1, lostText(model))

		if (model.connection.kind !== "connecting" || model.connection.epoch !== epoch) return model

		const attempt = model.connection.attempt + 1

		// The browser cannot read why an upgrade failed, and a claim that only probes never takes a
		// seat. After a reload the tab does not know its seat: the room may refuse a browser that
		// holds none, or the network may have failed one that does, so the first failure asks.
		if (Option.isNone(model.seat) && Option.isSome(model.code) && !model.requesting)
			return $.evolve({
				connection: { kind: "checking", attempt },
				requesting: true,
				// The notice of an earlier failure is out of date; any other stays.
				notice: attempt > 1 ? Option.none() : model.notice,
			}).run(
				// The probe names no seat of its own; this one is a placeholder.
				ProbeSeat.make({ origin: model.origin, code: model.code.value }),
			)

		const unopened = model.refusals.unopened + 1
		const counted = $.evolve({ refusals: { ...model.refusals, unopened } })

		if (unopened < probeAfter) return wait(counted, attempt, unreachable(attempt))

		// A claim already returned this browser's seat, and the socket still fails: stop.
		if (model.refusals.confirmed)
			return counted.evolve({
				connection: { kind: "stopped", reason: "socket-refused" },
				pending: Option.none(),
				...noSettings,
				notice: Option.some(
					`The room refuses this browser's connection, although it still holds ${Option.match(model.seat, { onNone: () => "a seat", onSome: seat => heldName(model, seat) })} for it. Reconnect to try again, or join again.`,
				),
			})

		// One probe asks the room whether it still holds this browser's seat. A tab that has a
		// request in flight does not ask.
		if (
			Option.isNone(model.seat) ||
			Option.isNone(model.code) ||
			model.requesting ||
			Option.isSome(model.pending)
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
			.run(ProbeSeat.make({ origin: model.origin, code: model.code.value }))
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
				renaming: Option.none(),
				pending: Option.none(),
				...noSettings,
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
				...noSettings,
				placementError: Option.none(),
				notice: Option.some(
					Option.isSome(model.pending)
						? `${inactiveText} Your last action was not applied.`
						: inactiveText,
				),
			})

		// The same account joined elsewhere. Nothing retries, or two browsers would take the seat
		// from each other for ever.
		if (code === movedClose.code) return moved($)

		if (reason === "room-unavailable")
			return $.evolve({
				connection: { kind: "unavailable" },
				pending: Option.none(),
				...noSettings,
				notice: Option.some(refusalText("room-unavailable")),
			})

		if (code === 1008)
			return $.evolve({
				connection: { kind: "stopped", reason: "seat-unknown" },
				pending: Option.none(),
				...noSettings,
				notice: Option.some(
					"The room no longer recognises this browser's seat. Reconnect to try again, or join to take an open seat.",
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
			case "snapshot":
				return receive($, message)
			case "accepted": {
				if (Option.isSome(model.sharing) && shares(model, Option.some(message.id))) {
					const { settings } = model.sharing.value

					// The room has these settings now, even where the view that shows them has yet to come.
					return share(
						$.evolve({
							sharing: Option.none(),
							held: Option.map(held => ({ ...held, settings })),
						}),
					)
				}

				if (!reply(model, Option.some(message.id))) return model
				const answered = $.evolve({ pending: Option.none() })

				// A host who is choosing settings stays on the control they are using.
				if (Option.isSome(model.settingsDraft) || model.sliding.length > 0) return answered

				return answered.run(
					...model.held.pipe(
						Option.map(snapshot => focusFor(snapshot.stage)),
						Option.toArray,
					),
				)
			}

			case "rejected": {
				// A rejection without an id answers whatever waits: the room could not read it.
				const unnamed = Option.isNone(message.id)
				const everything = unnamed || message.reason.kind === "room-unavailable"

				const answered =
					everything || reply(model, message.id) ? $.evolve({ pending: Option.none() }) : $

				// Settings chosen before a refused start were not refused with it, so they go out now.
				const settled = (
					everything || shares(model, message.id) ? answered.evolve(noSettings) : share(answered)
				).evolve({ placementError: Option.some(rejectionText(message.reason, model.held)) })

				return message.reason.kind === "room-unavailable"
					? settled.evolve({
							connection: { kind: "unavailable" },
							notice: Option.some(refusalText("room-unavailable")),
						})
					: settled
			}

			case "next-room":
				return enterNext($.evolve({ nextRoom: next => ({ ...next, ready: true }) }))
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
			return error($.evolve({ pending: Option.none(), ...noSettings }), sendText)

		if (shares($.model, Option.some(id))) return error($.evolve(noSettings), sendText)

		// A drop processed first already abandoned this action; its failed send still proves the
		// room never saw it, so say so. An older action's late failure is not news.
		return id === $.model.nextId - 1 ? error($, sendText) : $.model
	},
	TimedOutReply: ($, { id }) => {
		const { model } = $

		if (!reply(model, Option.some(id)) && !shares(model, Option.some(id))) return model

		// A socket that stays silent is treated as half-open. The next view decides what applied.
		return model.connection.kind === "open"
			? wait(
					$,
					model.connection.attempt + 1,
					"The room did not answer within 10 seconds. Reconnecting; your last action may not have applied.",
				)
			: $.evolve({ pending: Option.none() })
	},
	LandedCard: ($, { id, flown }) => {
		// A plaque has the fanfare of its award. A card that nobody saw land makes no sound.
		const ticks =
			flown && Array.some($.model.flights, flight => flight.id === id && !isAward(flight.card))

		const landed = $.evolve({ flights: Array.filter(flight => flight.id !== id) })

		return ticks ? landed.run(PlaySounds.make({ sounds: ["card-landed"] })) : landed
	},
	AttemptedTurn: ($, { attempt }) => submit($, attempt),
	AttemptedPlacement: ($, { attempt }) => submit($, attempt.attempt),
	BlockedTrades: ($, { seats, blocked }) => {
		const { connection, held, nextId } = $.model

		if (connection.kind !== "open") return error($, notConnectedText)

		// No move of the game, so nothing waits for its answer: the next view shows the block.
		const sent = $.evolve({ nextId: nextId + 1, placementError: Option.none() }).run(
			SendFrame.make({ message: { kind: "block-trades", id: nextId, seats, blocked } }),
		)

		const closesOffer =
			blocked &&
			Option.exists(
				held,
				({ stage }) =>
					stage.kind === "playing" &&
					stage.view.turn.kind === "responding" &&
					Option.exists(offerOf(stage.view), ({ from }) => seats.includes(from)),
			)

		// The offer goes, and with it the button that was pressed on it.
		return closesOffer ? sent.run(focusOn(ActionPanel)) : sent
	},
	ClickedPiece: ($, { kind }) =>
		Option.contains($.model.buildKind, kind)
			? $.evolve({ buildKind: Option.none() })
			: $.evolve({ buildKind: Option.some(kind), tapped: Option.none() }).run(
					focusInSight(BoardTargets),
				),
	TappedPlace: ($, { id }) => $.evolve({ tapped: Option.some(id) }),
	TappedAside: $ => $.evolve({ tapped: Option.none() }),
	ToggledGameLog: ($, { open }) =>
		$.evolve(open ? { gameLogOpen: true } : { gameLogOpen: false, gameLogFocused: false }),
	PinnedGameLog: ($, { pinned }) => $.evolve({ gameLogPinned: pinned }),
	// A phone has no room for a pinned log, and no pin to let it go.
	ResizedWindow: ($, { phone }) => (phone ? $.evolve({ gameLogPinned: false }) : $),
	FocusedGameLog: ($, { focused }) => $.evolve({ gameLogFocused: focused }),
	ToggledScore: ($, { open }) => $.evolve({ scoreOpen: open }),
	PressedEscape: $ =>
		Option.match($.model.buildKind, {
			onNone: () => $.evolve({ tapped: Option.none() }),
			onSome: kind => $.evolve({ buildKind: Option.none() }).run(focusOn(PieceButton.at(kind))),
		}),
})
