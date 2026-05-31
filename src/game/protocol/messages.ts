import { Effect } from "effect"
import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/errors/game"
import { RoomId, UserId } from "@/errors/lobby"
import { TradeOfferSchema } from "@/game/rules/trade-offer"
import {
	BuildingKindSchema,
	DEFAULT_TURN_TIMER_SECONDS,
	DEFAULT_VP_TO_WIN,
	DevCardSchema,
	GamePhaseSchema,
	MAX_TURN_TIMER_SECONDS,
	MAX_VP_TO_WIN,
	MIN_TURN_TIMER_SECONDS,
	MIN_VP_TO_WIN,
	PieceSchema,
	PortTypeSchema,
	ResourceSchema,
	TerrainSchema,
} from "@/game/types"

export const RequestId = S.String.pipe(S.brand("RequestId"))
export type RequestId = typeof RequestId.Type

/** Wire format for every WebSocket frame (versioned envelope). */
export const MessagePayloadSchema = S.Struct({
	v: S.Literal(1),
	type: S.Literals(["action", "event", "error"]),
	name: S.String,
	payload: S.Unknown,
	requestId: RequestId.pipe(S.optionalKey),
})

/** Parsed {@link MessagePayloadSchema}. */
export type MessageEnvelope = typeof MessagePayloadSchema.Type

/** Host-configurable match options validated at room creation. */
export const RoomSettingsSchema = S.Struct({
	victoryPoints: S.Int.check(
		S.isGreaterThanOrEqualTo(MIN_VP_TO_WIN),
		S.isLessThanOrEqualTo(MAX_VP_TO_WIN),
	).annotate({ default: DEFAULT_VP_TO_WIN }),
	turnTimerSeconds: S.Int.check(
		S.isGreaterThanOrEqualTo(MIN_TURN_TIMER_SECONDS),
		S.isLessThanOrEqualTo(MAX_TURN_TIMER_SECONDS),
	).annotate({ default: DEFAULT_TURN_TIMER_SECONDS }),
})
/** Inferred {@link RoomSettingsSchema}. */
export type RoomSettings = typeof RoomSettingsSchema.Type

/** One seated player in lobby or in-game player list broadcasts. */
export const LobbyPlayerSchema = S.Struct({
	userId: UserId,
	displayName: S.String,
	isHost: S.Boolean,
	ready: S.Boolean,
	color: S.String,
	isBot: S.Boolean.pipe(S.optionalKey),
})

/** Row in the public room browser (no secrets). */
export const PublicRoomSchema = S.Struct({
	roomId: RoomId,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
})

/** Inferred {@link PublicRoomSchema}. */
export type PublicRoom = typeof PublicRoomSchema.Type

/** Arguments for creating a new game room Durable Object. */
export type CreateRoomParams = {
	roomId: string
	name: string
	hostId: string
	hostName: string
}

/** POST body when a user joins an existing room. */
export type JoinRoomBody = {
	userId: string
	displayName: string
}

/** Payload sent to the public room list when a lobby opens. */
export type RegisterRoomBody = {
	roomId: string
	name: string
	hostName: string
	playerCount: number
	maxPlayers: number
	settings: RoomSettings
}

/** Payload sent to remove a room from the public list. */
export type UnregisterRoomBody = {
	roomId: string
}

/** Room the user can return to after leaving the game WebSocket. */
export const PendingReconnectRoomSchema = S.Struct({
	roomId: RoomId,
	roomName: S.String,
})

/** Inferred {@link PendingReconnectRoomSchema}. */
export type PendingReconnectRoom = typeof PendingReconnectRoomSchema.Type

/** User-session notification pushed over the user WebSocket. */
export type NotifyBody =
	| { type: "room_disconnected"; payload: PendingReconnectRoom }
	| { type: "room_reconnected"; payload: { roomId: string } }
	| { type: "room_kicked"; payload: { roomId: string } }

/** Static board layout broadcast to clients (terrain, ports, robber). */
export const BoardSnapshotSchema = S.Struct({
	hexes: S.Array(
		S.Struct({
			terrain: TerrainSchema,
			number: S.NullOr(S.Int),
		}),
	),
	ports: S.Array(
		S.Struct({
			type: PortTypeSchema,
			resource: S.NullOr(ResourceSchema),
			intersectionIds: S.Tuple([S.Int, S.Int]),
		}),
	),
	robberHexId: S.Int,
})

/** Inferred {@link BoardSnapshotSchema}. */
export type BoardSnapshot = typeof BoardSnapshotSchema.Type

/** Building ownership in log or partial payloads. */
export const BuildingSchema = S.Struct({
	playerId: UserId,
	kind: BuildingKindSchema,
})

/** Host settings patch (all fields optional). */
const PartialRoomSettingsSchema = S.Struct({
	victoryPoints: S.optionalKey(
		S.Int.check(S.isGreaterThanOrEqualTo(MIN_VP_TO_WIN), S.isLessThanOrEqualTo(MAX_VP_TO_WIN)),
	),
	turnTimerSeconds: S.optionalKey(
		S.Int.check(
			S.isGreaterThanOrEqualTo(MIN_TURN_TIMER_SECONDS),
			S.isLessThanOrEqualTo(MAX_TURN_TIMER_SECONDS),
		),
	),
})

/** All client-to-server game actions (discriminated on `type`). */
export const GameActionSchema = S.Union([
	S.Struct({ type: S.Literal("toggle_ready") }),
	S.Struct({ type: S.Literal("set_visibility"), public: S.Boolean }),
	S.Struct({ type: S.Literal("update_settings"), settings: PartialRoomSettingsSchema }),
	S.Struct({ type: S.Literal("kick_player"), playerId: UserId }),
	S.Struct({ type: S.Literal("add_bot") }),
	S.Struct({ type: S.Literal("remove_bot"), playerId: UserId }),
	S.Struct({ type: S.Literal("start_game") }),
	S.Struct({ type: S.Literal("setup_build_settlement"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("setup_build_road"), edgeId: S.Int }),
	S.Struct({ type: S.Literal("roll_dice") }),
	S.Struct({ type: S.Literal("end_turn") }),
	S.Struct({ type: S.Literal("build_road"), edgeId: S.Int }),
	S.Struct({ type: S.Literal("build_settlement"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("build_city"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("buy_dev_card") }),
	S.Struct({ type: S.Literal("activate_knight"), cardId: S.String }),
	S.Struct({
		type: S.Literal("play_road_building"),
		cardId: S.String,
		edgeId: S.Int,
	}),
	S.Struct({ type: S.Literal("place_road_building"), edgeId: S.Int }),
	S.Struct({
		type: S.Literal("play_year_of_plenty"),
		cardId: S.String,
		resources: S.Tuple([ResourceSchema, ResourceSchema]),
	}),
	S.Struct({
		type: S.Literal("play_monopoly"),
		cardId: S.String,
		resource: ResourceSchema,
	}),
	S.Struct({
		type: S.Literal("move_robber"),
		hexId: S.Int,
		stealFrom: S.optionalKey(UserId),
	}),
	S.Struct({ type: S.Literal("discard"), cards: PartialResourceHandSchema }),
	S.Struct({
		type: S.Literal("bank_trade"),
		give: PartialResourceHandSchema,
		receive: PartialResourceHandSchema,
	}),
	S.Struct({
		type: S.Literal("offer_trade"),
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
		targetId: S.optionalKey(UserId),
	}),
	S.Struct({
		type: S.Literal("counter_trade"),
		parentOfferId: S.String,
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
	}),
	S.Struct({
		type: S.Literal("accept_trade"),
		offerId: S.String,
		give: S.optionalKey(PartialResourceHandSchema),
	}),
	S.Struct({
		type: S.Literal("confirm_trade"),
		offerId: S.String,
		withPlayerId: UserId,
		take: S.optionalKey(PartialResourceHandSchema),
	}),
	S.Struct({ type: S.Literal("reject_trade"), offerId: S.String }),
	S.Struct({ type: S.Literal("cancel_trade"), offerId: S.String }),
	S.Struct({ type: S.Literal("heartbeat") }),
	S.Struct({ type: S.Literal("reconnect"), token: S.String }),
])

/** Parsed {@link GameActionSchema}. */
export type GameAction = typeof GameActionSchema.Type

/** Count of each resource in a hand or bank stock. */
const ResourceHandSchema = S.Record(ResourceSchema, S.Int)

/** Remaining roads, settlements, and cities in a player's supply. */
export const ProductionStockSchema = S.Struct({
	roads: S.Int,
	settlements: S.Int,
	cities: S.Int,
})

const DevCardWireSchema = S.Struct({
	id: S.String,
	type: DevCardSchema,
	playable: S.Boolean,
})

/** Per-viewer secrets sent only to that player's WebSocket. */
export const PlayerPrivateStateSchema = S.Struct({
	hand: ResourceHandSchema,
	devCards: S.Array(DevCardWireSchema),
	productionStock: ProductionStockSchema,
})

/** Inferred {@link PlayerPrivateStateSchema}. */
export type PlayerPrivateState = typeof PlayerPrivateStateSchema.Type

/** Opponent-visible stats for one seat. */
export const PlayerPublicStateSchema = S.Struct({
	userId: UserId,
	displayName: S.String,
	color: S.String,
	resourceCount: S.Int,
	devCardCount: S.Int,
	victoryPoints: S.Int,
	/** True total including hidden VP dev cards; only sent to that player's client. */
	trueVictoryPoints: S.optionalKey(S.Int),
	knightsPlayed: S.Int,
	longestRoad: S.Int,
})

/** Inferred {@link PlayerPublicStateSchema}. */
export type PlayerPublicState = typeof PlayerPublicStateSchema.Type

const ResourceGainSourceSchema = S.Literals(["dice", "setup", "year_of_plenty"])
const StealSourceSchema = S.Literals(["robber", "monopoly"])

/** Redactable action-log events streamed in {@link GamePublicState}. */
export const GameLogEntrySchema = S.Union([
	S.Struct({ kind: S.Literal("turn_separator") }),
	S.Struct({
		kind: S.Literal("built"),
		userId: UserId,
		piece: PieceSchema,
	}),
	S.Struct({
		kind: S.Literal("rolled"),
		userId: UserId,
		dice: S.Tuple([S.Int, S.Int]),
	}),
	S.Struct({
		kind: S.Literal("got_resources"),
		userId: UserId,
		resources: PartialResourceHandSchema,
		source: S.optionalKey(ResourceGainSourceSchema),
	}),
	S.Struct({ kind: S.Literal("insufficient_stock") }),
	S.Struct({
		kind: S.Literal("robber_blocked_production"),
		hexId: S.Int,
	}),
	S.Struct({
		kind: S.Literal("discarded"),
		userId: UserId,
		resources: PartialResourceHandSchema,
	}),
	S.Struct({
		kind: S.Literal("moved_robber"),
		userId: UserId,
		hexId: S.Int,
		stealFrom: S.optionalKey(UserId),
	}),
	S.Struct({
		kind: S.Literal("stole"),
		source: StealSourceSchema,
		thiefId: UserId,
		victimId: S.optionalKey(UserId),
		resource: S.optionalKey(ResourceSchema),
		amount: S.optionalKey(S.Int),
	}),
	S.Struct({
		kind: S.Literal("bought_dev_card"),
		userId: UserId,
	}),
	S.Struct({
		kind: S.Literal("activated_dev_card"),
		userId: UserId,
		cardType: DevCardSchema,
	}),
	S.Struct({
		kind: S.Literal("bank_traded"),
		userId: UserId,
		gave: PartialResourceHandSchema,
		took: PartialResourceHandSchema,
	}),
	S.Struct({
		kind: S.Literal("offered_trade"),
		userId: UserId,
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
	}),
	S.Struct({
		kind: S.Literal("accepted_trade"),
		fromUserId: UserId,
		toUserId: UserId,
		gave: PartialResourceHandSchema,
		took: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
	}),
	S.Struct({
		kind: S.Literal("player_disconnected"),
		userId: UserId,
	}),
	S.Struct({
		kind: S.Literal("player_reconnected"),
		userId: UserId,
	}),
])

/** Inferred {@link GameLogEntrySchema}. */
export type GameLogEntry = typeof GameLogEntrySchema.Type

const RoadWireSchema = S.Struct({
	edgeId: S.Int,
	playerId: UserId,
})

const BuildingWireSchema = S.Struct({
	intersectionId: S.Int,
	playerId: UserId,
	kind: BuildingKindSchema,
})

const RoadBuildingPendingSchema = S.Struct({
	userId: UserId,
	buildsRemaining: S.Int,
})

/** Full room snapshot broadcast to connected clients (secrets redacted). */
export const GamePublicStateSchema = S.Struct({
	roomId: RoomId,
	hostId: UserId,
	phase: GamePhaseSchema.pipe(S.withDecodingDefault(Effect.succeed("lobby"))),
	name: S.String,
	isPublic: S.Boolean.pipe(S.withDecodingDefault(Effect.succeed(false))),
	settings: RoomSettingsSchema,
	players: S.Array(LobbyPlayerSchema),
	board: S.NullOr(BoardSnapshotSchema).pipe(S.withDecodingDefault(Effect.succeed(null))),
	roads: S.Array(RoadWireSchema).pipe(S.withDecodingDefault(Effect.succeed([]))),
	buildings: S.Array(BuildingWireSchema).pipe(S.withDecodingDefault(Effect.succeed([]))),
	currentPlayerId: S.NullOr(UserId),
	setupRound: S.NullOr(S.Int),
	setupStep: S.NullOr(S.Int),
	setupTurnOrder: S.optionalKey(S.Array(S.Int)),
	setupPendingIntersection: S.NullOr(S.Int),
	lastDice: S.NullOr(S.Tuple([S.Int, S.Int])),
	longestRoadPlayerId: S.NullOr(UserId),
	largestArmyPlayerId: S.NullOr(UserId),
	winnerId: S.NullOr(UserId),
	pendingDiscard: S.Array(UserId),
	pendingRobberMove: S.Boolean,
	roadBuildingPending: S.optionalKey(S.NullOr(RoadBuildingPendingSchema)),
	devCardPlayedThisTurn: S.Boolean.pipe(S.withDecodingDefaultTypeKey(Effect.succeed(false))),
	bankStock: ResourceHandSchema,
	activeTradeOffers: S.Array(TradeOfferSchema),
	playerStates: S.Array(PlayerPublicStateSchema),
	devCardsRemaining: S.Int,
	actionLog: S.Array(GameLogEntrySchema).pipe(S.withDecodingDefaultTypeKey(Effect.succeed([]))),
	disconnectedUserIds: S.Array(UserId).pipe(S.withDecodingDefaultTypeKey(Effect.succeed([]))),
	turnDeadlineMs: S.optionalKey(S.NullOr(S.Int)),
})

/** Client-visible room snapshot broadcast to connected clients. */
export type GamePublicState = typeof GamePublicStateSchema.Type

/** Builds a version-1 {@link MessageEnvelope} for outbound WebSocket frames. */
export function createEnvelope(
	type: MessageEnvelope["type"],
	name: string,
	payload: unknown,
	requestId?: RequestId,
): MessageEnvelope {
	return {
		v: 1,
		type,
		name,
		payload,
		requestId,
	}
}

/** Validates a client action name and payload against {@link GameActionSchema}. */
export const decodeGameAction = S.decodeUnknownExit(GameActionSchema)

/** Parses and validates a raw WebSocket text frame */
export const decodeMessage = S.decodeUnknownExit(MessagePayloadSchema)

/** Validates room settings. */
export const decodeRoomSettings = S.decodeUnknownExit(RoomSettingsSchema)
