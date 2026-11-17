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

/** Room sequence number. It increases with every accepted transition, lobby included. */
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
 * The host frees a claimed seat in the lobby. The room deletes that seat's
 * credential and closes its sockets with {@link removedClose}.
 */
export const Remove = Schema.Struct({ kind: Schema.Literal("remove"), id: MessageId, seat: SeatId })

export type Remove = typeof Remove.Type

export const ClientMessage = Schema.Union([Submit, Start, Remove])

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
			"wrong-phase",
			"malformed",
			"too-large",
			"room-unavailable",
		]),
	}),
])

export type Rejection = typeof Rejection.Type

export const View = Schema.Struct({
	kind: Schema.Literal("view"),
	version: RoomVersion,
	view: RoomView,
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

/** Largest client frame the room reads, in UTF-16 code units. */
export const maxClientFrame = 16_384

/** JSON text codecs for socket frames. */
export const ClientFrame = Schema.fromJsonString(Schema.toCodecJson(ClientMessage))

export const ServerFrame = Schema.fromJsonString(Schema.toCodecJson(ServerMessage))
