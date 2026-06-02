import { Effect, Option, Struct, Types } from "effect"
import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/errors/game"
import { RoomIdSchema, UserIdSchema } from "@/errors/lobby"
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
	SetupRoundSchema,
	TerrainSchema,
} from "@/game/types"

/** Count of each resource in a hand or bank stock. */
export const ResourceHandSchema = S.Record(ResourceSchema, S.Int)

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
export type RoomSettings = typeof RoomSettingsSchema.Type

/** One seated player in lobby or in-game player list broadcasts. */
export const LobbyPlayerSchema = S.Struct({
	userId: UserIdSchema,
	displayName: S.String,
	isHost: S.Boolean,
	ready: S.Boolean,
	color: S.String,
	isBot: S.Boolean.pipe(S.optionalKey),
})

/** Static board layout (terrain, ports, robber). */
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
/** Wire and UI board layout (read-only). */
export type ReadonlyBoardSnapshot = typeof BoardSnapshotSchema.Type

/** Authoritative board layout stored on {@link GameState}. */
export type BoardSnapshot = Types.DeepMutable<typeof BoardSnapshotSchema.Type>

const ResourceGainSourceSchema = S.Literals(["dice", "setup", "year_of_plenty"])
const StealSourceSchema = S.Literals(["robber", "monopoly"])

/** Redactable action-log events streamed to clients. */
export const GameLogEntrySchema = S.Union([
	S.Struct({ kind: S.Literal("turn_separator") }),
	S.Struct({
		kind: S.Literal("built"),
		userId: UserIdSchema,
		piece: PieceSchema,
	}),
	S.Struct({
		kind: S.Literal("rolled"),
		userId: UserIdSchema,
		dice: S.Tuple([S.Int, S.Int]),
	}),
	S.Struct({
		kind: S.Literal("got_resources"),
		userId: UserIdSchema,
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
		userId: UserIdSchema,
		resources: PartialResourceHandSchema,
	}),
	S.Struct({
		kind: S.Literal("moved_robber"),
		userId: UserIdSchema,
		hexId: S.Int,
		stealFrom: S.optionalKey(UserIdSchema),
	}),
	S.Struct({
		kind: S.Literal("stole"),
		source: StealSourceSchema,
		thiefId: UserIdSchema,
		victimId: S.optionalKey(UserIdSchema),
		resource: S.optionalKey(ResourceSchema),
		amount: S.optionalKey(S.Int),
	}),
	S.Struct({
		kind: S.Literal("bought_dev_card"),
		userId: UserIdSchema,
	}),
	S.Struct({
		kind: S.Literal("activated_dev_card"),
		userId: UserIdSchema,
		cardType: DevCardSchema,
	}),
	S.Struct({
		kind: S.Literal("bank_traded"),
		userId: UserIdSchema,
		gave: PartialResourceHandSchema,
		took: PartialResourceHandSchema,
	}),
	S.Struct({
		kind: S.Literal("offered_trade"),
		userId: UserIdSchema,
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
	}),
	S.Struct({
		kind: S.Literal("accepted_trade"),
		fromUserId: UserIdSchema,
		toUserId: UserIdSchema,
		gave: PartialResourceHandSchema,
		took: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
	}),
	S.Struct({
		kind: S.Literal("player_disconnected"),
		userId: UserIdSchema,
	}),
	S.Struct({
		kind: S.Literal("player_reconnected"),
		userId: UserIdSchema,
	}),
])
export type GameLogEntry = typeof GameLogEntrySchema.Type

/** Remaining roads, settlements, and cities in a player's supply. */
export const ProductionStockSchema = S.Struct({
	roads: S.Int,
	settlements: S.Int,
	cities: S.Int,
})
export type ProductionStock = Types.DeepMutable<typeof ProductionStockSchema.Type>

/** One development card in a player's hand. */
export const DevCardStateSchema = S.Struct({
	id: S.String,
	type: DevCardSchema,
	playable: S.Boolean,
	playedThisTurn: S.optionalKey(S.Boolean),
})
export type DevCard = Types.DeepMutable<typeof DevCardStateSchema.Type>

/** Per-player hidden and scoring state for one seat. */
export const PlayerStateSchema = S.Struct({
	userId: UserIdSchema,
	displayName: S.String,
	color: S.String,
	hand: ResourceHandSchema,
	devCards: S.Array(DevCardStateSchema),
	knightsPlayed: S.Int,
	freeRoads: S.Int,
	victoryPointCards: S.Int,
	productionStock: ProductionStockSchema,
})
export type PlayerState = Types.DeepMutable<typeof PlayerStateSchema.Type>

/** Road segment on a board edge. */
export const RoadSchema = S.Struct({
	edgeId: S.Int,
	playerId: UserIdSchema,
})
export type Road = Types.DeepMutable<typeof RoadSchema.Type>

/** Settlement or city on an intersection. */
export const BoardBuildingSchema = S.Struct({
	intersectionId: S.Int,
	playerId: UserIdSchema,
	kind: BuildingKindSchema,
})
export type Building = Types.DeepMutable<typeof BoardBuildingSchema.Type>

export const RoadBuildingPendingSchema = S.Struct({
	userId: UserIdSchema,
	buildsRemaining: S.Int,
})
export type RoadBuildingPending = Types.DeepMutable<typeof RoadBuildingPendingSchema.Type>

export type LobbyPlayer = Types.DeepMutable<typeof LobbyPlayerSchema.Type>

/** Shared field schemas between authoritative state and client-visible snapshots. */
export const GameStatePhaseField = GamePhaseSchema
export const GameStateRoomIdField = RoomIdSchema
export const GameStateNameField = S.String
export const GameStateHostIdField = UserIdSchema
export const GameStateIsPublicField = S.Boolean
export const GameStateSettingsField = RoomSettingsSchema
export const GameStatePlayersField = S.Array(LobbyPlayerSchema)
export const GameStateBoardField = S.NullOr(BoardSnapshotSchema)
export const GameStateRoadsField = S.Array(RoadSchema)
export const GameStateBuildingsField = S.Array(BoardBuildingSchema)
export const GameStateSetupRoundField = S.NullOr(SetupRoundSchema)
export const GameStateSetupStepField = S.Int
export const GameStateSetupTurnOrderField = S.Array(S.Int)
export const GameStateSetupPendingIntersectionField = S.NullOr(S.Int)
export const GameStateLastDiceField = S.NullOr(S.Tuple([S.Int, S.Int]))
export const GameStateLongestRoadPlayerIdField = S.NullOr(UserIdSchema)
export const GameStateLargestArmyPlayerIdField = S.NullOr(UserIdSchema)
export const GameStateWinnerIdField = S.NullOr(UserIdSchema)
export const GameStatePendingDiscardField = S.Array(UserIdSchema)
export const GameStatePendingRobberMoveField = S.Boolean
export const GameStateRoadBuildingPendingField = S.NullOr(RoadBuildingPendingSchema)
export const GameStateDevCardPlayedThisTurnField = S.Boolean
export const GameStateBankStockField = ResourceHandSchema
export const GameStateActionLogField = S.Array(GameLogEntrySchema)
export const GameStateDisconnectedUserIdsField = S.Array(UserIdSchema)
export const GameStateActiveTradeOffersField = S.Array(TradeOfferSchema)

/** Authoritative in-memory and persisted room state (source of truth). */
export const GameStateSchema = S.Struct({
	phase: GameStatePhaseField,
	roomId: GameStateRoomIdField,
	name: GameStateNameField,
	hostId: GameStateHostIdField,
	isPublic: GameStateIsPublicField,
	settings: GameStateSettingsField,
	players: GameStatePlayersField,
	playerStates: S.Array(PlayerStateSchema),
	board: GameStateBoardField,
	roads: GameStateRoadsField,
	buildings: GameStateBuildingsField,
	currentPlayerIndex: S.Int,
	setupRound: GameStateSetupRoundField,
	setupStep: GameStateSetupStepField,
	setupTurnOrder: GameStateSetupTurnOrderField,
	setupPendingIntersection: GameStateSetupPendingIntersectionField,
	lastDice: GameStateLastDiceField,
	hasRolled: S.Boolean,
	hasBuiltThisTurn: S.Boolean,
	devCardPlayedThisTurn: GameStateDevCardPlayedThisTurnField,
	longestRoadPlayerId: GameStateLongestRoadPlayerIdField,
	largestArmyPlayerId: GameStateLargestArmyPlayerIdField,
	winnerId: GameStateWinnerIdField,
	pendingDiscard: GameStatePendingDiscardField,
	pendingRobberMove: GameStatePendingRobberMoveField,
	roadBuildingPending: GameStateRoadBuildingPendingField,
	activeTradeOffers: GameStateActiveTradeOffersField,
	bankStock: GameStateBankStockField,
	devDeck: S.Array(DevCardSchema),
	seed: S.Int,
	actionLog: GameStateActionLogField,
	disconnectedUserIds: GameStateDisconnectedUserIdsField,
	bannedUserIds: S.Array(UserIdSchema),
	turnRollDeadlineMs: S.NullOr(S.Int),
	turnActionDeadlineMs: S.NullOr(S.Int),
	turnDiscardDeadlineMs: S.NullOr(S.Int),
	turnActionFrozenRemainingMs: S.NullOr(S.Int),
})

/** Authoritative in-memory match state for a game room Durable Object. */
export type GameState = Types.DeepMutable<typeof GameStateSchema.Type>

/** Opponent-visible stats for one seat (derived from {@link PlayerStateSchema}). */
export const PlayerPublicStateSchema = S.Struct({
	userId: UserIdSchema,
	displayName: S.String,
	color: S.String,
	resourceCount: S.Int,
	devCardCount: S.Int,
	victoryPoints: S.Int,
	trueVictoryPoints: S.optionalKey(S.Int),
	knightsPlayed: S.Int,
	longestRoad: S.Int,
})
export type PlayerPublicState = typeof PlayerPublicStateSchema.Type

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
export type PlayerPrivateState = typeof PlayerPrivateStateSchema.Type

/** Authoritative-only or renamed keys stripped from {@link GamePublicStateSchema}. */
const GAME_STATE_KEYS_NOT_IN_PUBLIC = [
	"playerStates",
	"currentPlayerIndex",
	"hasRolled",
	"hasBuiltThisTurn",
	"devDeck",
	"seed",
	"bannedUserIds",
	"turnRollDeadlineMs",
	"turnActionDeadlineMs",
	"turnDiscardDeadlineMs",
	"turnActionFrozenRemainingMs",
	"setupTurnOrder",
	"roadBuildingPending",
] as const satisfies ReadonlyArray<keyof typeof GameStateSchema.Type>

/**
 * Client-visible room snapshot. Shared fields reuse {@link GameStateSchema};
 * projections and renames are applied in {@link toPublicState}.
 */
export const GamePublicStateSchema = GameStateSchema.mapFields(fields =>
	Struct.assign(Struct.omit(fields, GAME_STATE_KEYS_NOT_IN_PUBLIC), {
		currentPlayerId: S.NullOr(UserIdSchema),
		playerStates: S.Array(PlayerPublicStateSchema),
		devCardsRemaining: S.Int,
		setupTurnOrder: S.optionalKey(GameStateSetupTurnOrderField),
		roadBuildingPending: S.optionalKey(GameStateRoadBuildingPendingField),
		turnDeadlineMs: S.optionalKey(S.NullOr(S.Int)),
	}),
)
export type GamePublicState = typeof GamePublicStateSchema.Type

const toMutableGameState = (state: typeof GameStateSchema.Type): GameState => state as GameState

/** Decodes persisted storage into {@link GameState}. */
export const decodeGameState = (input: unknown): Effect.Effect<GameState, S.SchemaError> =>
	S.decodeUnknownEffect(GameStateSchema)(input).pipe(Effect.map(toMutableGameState))

/** Decodes optional persisted room state; missing or invalid blobs become `null`. */
export const decodeStoredGameState = (raw: unknown): Effect.Effect<GameState | null> =>
	raw == null
		? Effect.succeed(null)
		: decodeGameState(raw).pipe(Effect.option, Effect.map(Option.getOrNull))

/** Re-validates in-memory state after domain transitions. */
export const decodeKnownGameState = (state: GameState): Effect.Effect<GameState, S.SchemaError> =>
	S.decodeEffect(GameStateSchema)(state).pipe(Effect.map(toMutableGameState))
