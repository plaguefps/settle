import {
	PlacementView,
	PlayerView,
	SeatId,
	SetupAttempt,
	SetupRejection,
	TurnAttempt,
	TurnRejection,
} from "@settle/game-engine"
import { Board } from "@settle/game-model"
import { Record, Schema } from "effect"

/** Client-chosen correlation number echoed by `Accepted` and `Rejected`. */
export const MessageId = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
)

export type MessageId = typeof MessageId.Type

/**
 * Room sequence number. It increases with every accepted transition, lobby
 * included. A change of who plays a seat during a game is not one: the seat's
 * game state stays the same.
 */
export const RoomVersion = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
)

export type RoomVersion = typeof RoomVersion.Type

export const LobbyView = Schema.Struct({
	kind: Schema.Literal("lobby"),
	viewer: SeatId,
	host: SeatId,
	board: Board,
	seats: Schema.Array(Schema.Struct({ id: SeatId, claimed: Schema.Boolean })).check(
		Schema.isBetweenLength(4, 4),
	),
})

export type LobbyView = typeof LobbyView.Type

const ownedBy = <
	Frame extends {
		readonly viewer: SeatId
		readonly view: { readonly own: { readonly id: SeatId } }
	},
>(
	frame: Frame,
) => frame.viewer === frame.view.own.id

/** Setup as one seat sees it. Its only hand is the viewer's own. */
export const PlacingView = Schema.Struct({
	kind: Schema.Literal("placing"),
	viewer: SeatId,
	board: Board,
	view: PlacementView,
}).check(Schema.makeFilter(ownedBy))

export type PlacingView = typeof PlacingView.Type

/** Every engine turn attempt kind. The type fails the build if the engine adds, drops or renames one. */
const turnKinds = {
	"retry-deck": true,
	"buy-development": true,
	"play-knight": true,
	"play-road-building": true,
	"play-year-of-plenty": true,
	"play-monopoly": true,
	"free-road": true,
	roll: true,
	"propose-trade": true,
	"counter-trade": true,
	"accept-trade": true,
	"close-trade": true,
	maritime: true,
	"end-turn": true,
	build: true,
	discard: true,
	"move-robber": true,
	"choose-victim": true,
	"retry-theft": true,
} as const satisfies { readonly [Kind in TurnAttempt["kind"]]: true }

/**
 * Who made the turn attempt the room last accepted, and its kind. Both are
 * public at the table. The attempt itself is not sent: a discard names its cards.
 * Views alone cannot tell an accepted trade from a closed one, or who closed it.
 */
export const LastAction = Schema.Struct({
	seat: SeatId,
	kind: Schema.Literals(Record.keys(turnKinds)),
	/**
	 * True when the room made this move for a player: their clock ran out, or
	 * their seat is absent. A bot seat's moves are its own, so theirs is false.
	 */
	auto: Schema.Boolean,
})

export type LastAction = typeof LastAction.Type

/** Normal play as one seat sees it. Its only hand and development cards are the viewer's own. */
export const PlayingView = Schema.Struct({
	kind: Schema.Literal("playing"),
	viewer: SeatId,
	board: Board,
	view: PlayerView,
	/** The accepted turn attempt that produced this view; none right after setup. */
	action: Schema.Option(LastAction),
}).check(Schema.makeFilter(ownedBy))

export type PlayingView = typeof PlayingView.Type

/** Every view a socket can receive. Each variant is projected for its `viewer` alone. */
export const RoomView = Schema.Union([LobbyView, PlacingView, PlayingView])

export type RoomView = typeof RoomView.Type

export const Submit = Schema.Struct({
	kind: Schema.Literal("submit"),
	id: MessageId,
	attempt: Schema.Union([SetupAttempt, TurnAttempt]),
})

export type Submit = typeof Submit.Type

export const Start = Schema.Struct({ kind: Schema.Literal("start"), id: MessageId })

export type Start = typeof Start.Type

/**
 * The host frees a taken seat in the lobby. A seat a player took from a bot
 * goes back to the bot instead; during a game only such a player can be
 * removed. The room deletes a player's credential and closes their sockets
 * with {@link removedClose}; a bot has neither.
 */
export const Remove = Schema.Struct({ kind: Schema.Literal("remove"), id: MessageId, seat: SeatId })

export type Remove = typeof Remove.Type

/** The host gives the lowest free seat to a bot, in the lobby. `remove` takes the bot out again. */
export const AddBot = Schema.Struct({ kind: Schema.Literal("add-bot"), id: MessageId })

export type AddBot = typeof AddBot.Type

export const ClientMessage = Schema.Union([Submit, Start, Remove, AddBot])

export type ClientMessage = typeof ClientMessage.Type

export const Rejection = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("setup"), reason: SetupRejection }),
	Schema.Struct({ kind: Schema.Literal("turn"), reason: TurnRejection }),
	Schema.Struct({
		kind: Schema.Literals([
			"wrong-seat",
			"not-host",
			"roster",
			"not-removable",
			/** No seat is free for a bot. */
			"full",
			"wrong-phase",
			"malformed",
			"too-large",
			"room-unavailable",
			"absent",
		]),
	}),
])

export type Rejection = typeof Rejection.Type

/** Milliseconds: a server epoch time or a duration. */
export const Millis = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
)

export type Millis = typeof Millis.Type

/**
 * Every decision the room keeps a clock for. `placement` is one seat's whole
 * initial placement turn, `roll` the time before the roll, and `turn` the rest
 * of the turn after it; the others are sub-decisions with their own clock.
 */
export const ClockDecision = Schema.Literals([
	"placement",
	"roll",
	"turn",
	"robber",
	"victim",
	"free-road",
	"trade",
	"discard",
])

export type ClockDecision = typeof ClockDecision.Type

/**
 * One public clock. `running` counts down to `deadline`, a server epoch time;
 * `left` is the time that was left when the room sent the frame, so a client
 * can count down without trusting its own wall clock. (The name `remaining`
 * belongs to the deck, which no frame may carry.) `paused` holds the turn clock
 * while a sub-decision or a discard window runs. `bot` means no clock runs: the
 * seat is a bot or absent, or its clock ran out, and the bot plays that decision.
 */
export const DecisionClock = Schema.Struct({
	decision: ClockDecision,
	/** The seats that owe this decision: every owing seat for a discard window, otherwise one. */
	seats: Schema.Array(SeatId).check(Schema.isBetweenLength(1, 4)),
	timer: Schema.Union([
		Schema.Struct({ kind: Schema.Literal("running"), deadline: Millis, left: Millis }),
		Schema.Struct({ kind: Schema.Literal("paused"), left: Millis }),
		Schema.Struct({ kind: Schema.Literal("bot") }),
	]),
})

export type DecisionClock = typeof DecisionClock.Type

/**
 * A seat's view and the room's public clocks, absent seats, bot seats, and
 * seats taken from bots. All are public: every seat receives the same ones. The decision on screen
 * comes first; the turn clock follows when a sub-decision pauses it or a trade
 * offer runs beside it. `absent` lists the players' seats the bot plays because
 * their turn or placement clock ran out, until each joins again. `bots` lists
 * the seats bots hold, in every phase; it is the only place a client learns
 * which they are, and none of them is ever absent. `overBots` lists the seats a
 * player took from a bot, which the bot takes back when the host removes them.
 * A player taking a bot's seat during a game, and the bot taking it back, change
 * both lists without a new version. Lobbies have no clocks and no absent seats;
 * a finished game has no clocks and keeps its absent seats.
 */
export const View = Schema.Struct({
	kind: Schema.Literal("view"),
	version: RoomVersion,
	view: RoomView,
	clocks: Schema.Array(DecisionClock).check(Schema.isMaxLength(3)),
	absent: Schema.Array(SeatId).check(Schema.isMaxLength(4)),
	bots: Schema.Array(SeatId).check(Schema.isMaxLength(4)),
	overBots: Schema.Array(SeatId).check(Schema.isMaxLength(4)),
})

export type View = typeof View.Type

export const Accepted = Schema.Struct({ kind: Schema.Literal("accepted"), id: MessageId })

export type Accepted = typeof Accepted.Type

export const Rejected = Schema.Struct({
	kind: Schema.Literal("rejected"),
	id: Schema.Option(MessageId),
	reason: Rejection,
})

export type Rejected = typeof Rejected.Type

/**
 * Every frame the room sends. Only `View` carries game state. After an
 * accepted submit the caller receives both its new `View` and `Accepted`, in
 * either order; clients must not depend on the order.
 */
export const ServerMessage = Schema.Union([View, Accepted, Rejected])

export type ServerMessage = typeof ServerMessage.Type

/**
 * The close the room sends a socket whose seat the host removed. Codes 4000 to
 * 4999 are for applications; the room's other closes use standard codes.
 */
export const removedClose = { code: 4001, reason: "removed" } as const

/**
 * The close the room sends every socket of a seat whose turn clock ran out.
 * The seat is absent: the bot plays it until the player joins again, which a
 * client does only when the player asks, never on its own.
 */
export const inactiveClose = { code: 4002, reason: "inactive" } as const

/** Largest client frame the room reads, in UTF-16 code units. */
export const maxClientFrame = 16_384

/** JSON text codecs for socket frames. */
export const ClientFrame = ClientMessage.pipe(Schema.toCodecJson, Schema.fromJsonString)

export const ServerFrame = ServerMessage.pipe(Schema.toCodecJson, Schema.fromJsonString)
