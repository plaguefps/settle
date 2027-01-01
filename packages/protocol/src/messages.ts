import {
	GameRules,
	PlayerView,
	SeatId,
	SetupAttempt,
	SetupRejection,
	SetupView,
	standardRules,
	TradeTerms,
	TurnAttempt,
	TurnRejection,
} from "@settle/game-engine"
import { Board, Resource } from "@settle/game-model"
import { Record, Schema } from "effect"
import { SeatColors } from "./colors"
import { GuestName } from "./guest-name"

/** Client-chosen correlation number echoed by `Accepted` and `Rejected`. */
export const MessageId = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
)

export type MessageId = typeof MessageId.Type

/** Room sequence number. It increases with every accepted transition, lobby included. */
export const RoomVersion = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
)

export type RoomVersion = typeof RoomVersion.Type

/** The shortest and longest turn timer, and how far apart its choices are, in seconds. */
export const turnSecondsLimit = { minimum: 10, maximum: 240, step: 5 } as const

/** What the host chooses in the lobby: the rules of the game, and how long a turn lasts. */
export const RoomSettings = Schema.Struct({
	...GameRules.fields,
	/** The time a turn starts with once its dice are rolled. Some actions add to it. */
	turnSeconds: Schema.Int.check(
		Schema.isBetween(turnSecondsLimit),
		Schema.isMultipleOf(turnSecondsLimit.step),
	),
})

export type RoomSettings = typeof RoomSettings.Type

/** What a new room starts with. */
export const standardSettings: RoomSettings = { ...standardRules, turnSeconds: 60 }

export const LobbyStage = Schema.Struct({
	kind: Schema.Literal("lobby"),
	viewer: SeatId,
	host: SeatId,
	board: Board,
	seats: Schema.Array(Schema.Struct({ id: SeatId, claimed: Schema.Boolean })).check(
		Schema.isBetweenLength(4, 4),
	),
})

export type LobbyStage = typeof LobbyStage.Type

type ViewerOwnedStage = {
	readonly viewer: SeatId
	readonly view: { readonly own: { readonly id: SeatId } }
}

const ownedBy = <Stage extends ViewerOwnedStage>(stage: Stage) => stage.viewer === stage.view.own.id

/** Setup as one seat sees it. Its only hand is the viewer's own. */
export const SetupStage = Schema.Struct({
	kind: Schema.Literal("setup"),
	viewer: SeatId,
	board: Board,
	view: SetupView,
}).check(Schema.makeFilter(ownedBy))

export type SetupStage = typeof SetupStage.Type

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
	"respond-trade": true,
	"confirm-trade": true,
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
 * public at the table. The attempt itself is not sent, only what the fields below say of it.
 * Views alone cannot tell an accepted trade from a closed one, who closed it, or which of the
 * seats that agreed to it traded.
 */
export const LastAction = Schema.Struct({
	seat: SeatId,
	kind: Schema.Literals(Record.keys(turnKinds)),
	/**
	 * True when the room made this move for a player: their clock ran out, or
	 * their seat is absent. A bot seat's moves are its own, so theirs is false.
	 */
	auto: Schema.Boolean,
	/** The seat a `confirm-trade` traded with, and none for any other move. Both ends of a trade are public. */
	partner: Schema.OptionFromOptionalKey(SeatId),
	/** The resource a `play-monopoly` named, and none for any other move. Its player says it aloud. */
	resource: Schema.OptionFromOptionalKey(Resource),
	/**
	 * What a `roll`, `maritime`, `play-year-of-plenty` or `discard` gave the bank and took from it, for
	 * all seats together, and none for any other move. These cards are public even where the bank is
	 * hidden, as a table sees each one go to or leave its pile. A payment that empties a pile can so
	 * tell what that pile held.
	 */
	exchange: Schema.OptionFromOptionalKey(TradeTerms),
})

export type LastAction = typeof LastAction.Type

/** Normal play as one seat sees it. Its only hand and development cards are the viewer's own. */
export const PlayingStage = Schema.Struct({
	kind: Schema.Literal("playing"),
	viewer: SeatId,
	board: Board,
	view: PlayerView,
	/** The accepted turn attempt that produced this view; none right after setup. */
	action: Schema.Option(LastAction),
}).check(Schema.makeFilter(ownedBy))

export type PlayingStage = typeof PlayingStage.Type

/** Every room stage a socket can receive. Each variant is projected for its `viewer` alone. */
export const RoomStage = Schema.Union([LobbyStage, SetupStage, PlayingStage])

export type RoomStage = typeof RoomStage.Type

export const Submit = Schema.Struct({
	kind: Schema.Literal("submit"),
	id: MessageId,
	attempt: Schema.Union([SetupAttempt, TurnAttempt]),
})

export type Submit = typeof Submit.Type

/**
 * The host starts the game. `settings` are the ones their page showed: a room that has others by
 * then refuses, so nobody starts a game by rules they did not see. A page from before there were
 * settings names none.
 */
export const Start = Schema.Struct({
	kind: Schema.Literal("start"),
	id: MessageId,
	settings: Schema.OptionFromOptionalKey(RoomSettings),
})

export type Start = typeof Start.Type

/**
 * The host frees a taken seat in the lobby. The room deletes a player's
 * credential and closes their sockets with {@link removedClose}; a bot has
 * neither.
 */
export const Remove = Schema.Struct({ kind: Schema.Literal("remove"), id: MessageId, seat: SeatId })

export type Remove = typeof Remove.Type

/** The host gives the lowest free seat to a bot, in the lobby. `remove` takes the bot out again. */
export const AddBot = Schema.Struct({ kind: Schema.Literal("add-bot"), id: MessageId })

export type AddBot = typeof AddBot.Type

/** The host changes the room's settings, in the lobby. It carries all of them, so the last one sent stands. */
export const Configure = Schema.Struct({
	kind: Schema.Literal("configure"),
	id: MessageId,
	settings: RoomSettings,
})

export type Configure = typeof Configure.Type

/**
 * A player stops offers from `seats` reaching them, or lets them through again. It adds or takes
 * away the seats it names, so sending it twice changes nothing more.
 */
export const BlockTrades = Schema.Struct({
	kind: Schema.Literal("block-trades"),
	id: MessageId,
	seats: Schema.Array(SeatId).check(Schema.isBetweenLength(1, 4)),
	blocked: Schema.Boolean,
})

export type BlockTrades = typeof BlockTrades.Type

/** A guest changes their name, in the lobby. The room keeps the number they have. */
export const Rename = Schema.Struct({
	kind: Schema.Literal("rename"),
	id: MessageId,
	name: GuestName,
})

export type Rename = typeof Rename.Type

export const ClientMessage = Schema.Union([
	Submit,
	Start,
	Remove,
	AddBot,
	Configure,
	BlockTrades,
	Rename,
])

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
			/** A rename from a player whose name is their account's. */
			"not-guest",
			/** No seat is free for a bot. */
			"full",
			"wrong-phase",
			/** A start named other settings than the room has. */
			"settings-changed",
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

/** Names a player's picture in the room's own path. It says nothing of the account it came from. */
export const avatarKeyPattern = "[0-9a-z_]{1,64}"

export const AvatarKey = Schema.String.check(Schema.isPattern(new RegExp(`^${avatarKeyPattern}$`)))

export type AvatarKey = typeof AvatarKey.Type

/** A player as the table shows them: by their account, or by a guest's name and number, such as `Bob#1234`. A bot has none, and goes by its colour. */
export const SeatProfile = Schema.Struct({
	seat: SeatId,
	name: Schema.String.check(Schema.isBetweenLength(1, 64)),
	avatar: Schema.Option(AvatarKey),
	/** Whether the player has no account. Only such a player may change their name, in the lobby. */
	guest: Schema.Boolean,
})

export type SeatProfile = typeof SeatProfile.Type

/**
 * A seat's room snapshot: its stage projection plus the room's public clocks,
 * absent seats, bot seats, profiles, and colors. All five are public: every seat receives the
 * same ones, except that a seat whose block answers an offer is not told that it owes one.
 * The decision on screen comes first; the turn clock follows when a
 * sub-decision pauses it or a trade offer runs beside it. `absent` lists the
 * players' seats the bot plays because their turn or placement clock ran out,
 * until each joins again. `bots` lists the seats the host gave to bots, in
 * every phase; it is the only place a client learns which they are, and none of
 * them is ever absent. Lobbies have no clocks and no absent seats; a finished
 * game has no clocks and keeps its absent seats. `profiles` lists the players
 * by name; a guest may change theirs until the game starts. `colors` holds the color of every
 * seat, a free one too, which the room drew when it was created. `settings` are the ones the
 * host chose, which stand once the game starts. `blocked` is private: the seats whose
 * trade offers this viewer blocks, which no other seat is told.
 */
export const RoomSnapshot = Schema.Struct({
	kind: Schema.Literal("snapshot"),
	version: RoomVersion,
	stage: RoomStage,
	clocks: Schema.Array(DecisionClock).check(Schema.isMaxLength(3)),
	absent: Schema.Array(SeatId).check(Schema.isMaxLength(4)),
	bots: Schema.Array(SeatId).check(Schema.isMaxLength(4)),
	profiles: Schema.Array(SeatProfile).check(Schema.isMaxLength(4)),
	colors: SeatColors,
	settings: RoomSettings,
	blocked: Schema.Array(SeatId).check(Schema.isMaxLength(4)),
})

export type RoomSnapshot = typeof RoomSnapshot.Type

export const Accepted = Schema.Struct({ kind: Schema.Literal("accepted"), id: MessageId })

export type Accepted = typeof Accepted.Type

export const Rejected = Schema.Struct({
	kind: Schema.Literal("rejected"),
	id: Schema.Option(MessageId),
	reason: Rejection,
})

export type Rejected = typeof Rejected.Type

/**
 * The host of this finished game opened a room for the next one. It follows every view of the
 * finished game. `RoomsApi` `next` seats the browser there.
 */
export const NextRoom = Schema.Struct({ kind: Schema.Literal("next-room") })

export type NextRoom = typeof NextRoom.Type

/**
 * Every frame the room sends. Only `RoomSnapshot` carries game state. After an
 * accepted submit the caller receives both its new `RoomSnapshot` and
 * `Accepted`, in either order; clients must not depend on the order.
 */
export const ServerMessage = Schema.Union([RoomSnapshot, Accepted, Rejected, NextRoom])

export type ServerMessage = typeof ServerMessage.Type

/**
 * The close the room sends a socket whose seat the host removed. Codes 4000 to
 * 4999 are for applications; the room's other closes use standard codes.
 */
export const removedClose = { code: 4001, reason: "removed" } as const

/**
 * The close the room sends every socket of a seat whose player went idle.
 * The seat is absent: the bot plays it until the player joins again, which a
 * client does only when the player asks, never on its own.
 */
export const inactiveClose = { code: 4002, reason: "inactive" } as const

/**
 * The close the room sends every socket of a seat whose player took it over from
 * another browser. Like {@link inactiveClose}, only the player's own choice
 * brings the seat back, or two browsers would take it from each other for ever.
 */
export const movedClose = { code: 4003, reason: "moved" } as const

/** Largest client frame the room reads, in UTF-16 code units. */
export const maxClientFrame = 16_384

/** JSON text codecs for socket frames. */
export const ClientFrame = ClientMessage.pipe(Schema.toCodecJson, Schema.fromJsonString)

export const ServerFrame = ServerMessage.pipe(Schema.toCodecJson, Schema.fromJsonString)
