import { Struct, Types } from "effect"
import * as S from "effect/Schema"
import { ResourceHandSchema, BoardSnapshotSchema } from "@/shared/game/protocol/state/board"
import { LobbyPlayerSchema } from "@/shared/game/protocol/state/lobby"
import { GameLogEntrySchema } from "@/shared/game/protocol/state/log"
import { RoomSettingsSchema } from "@/shared/game/protocol/state/settings"
import { TradeOfferSchema } from "@/shared/game/protocol/state/trading"
import {
	BuildingKindSchema,
	DevCardSchema,
	GamePhaseSchema,
	SetupRoundSchema,
} from "@/shared/game/types"
import { RoomIdSchema, UserIdSchema, DevCardIdSchema } from "@/shared/types/ids"

export const ProductionStockSchema = S.Struct({
	roads: S.Int,
	settlements: S.Int,
	cities: S.Int,
})
export type ProductionStock = Types.DeepMutable<typeof ProductionStockSchema.Type>

export const DevCardStateSchema = S.Struct({
	id: DevCardIdSchema,
	type: DevCardSchema,
	playable: S.Boolean,
	playedThisTurn: S.optionalKey(S.Boolean),
})
export type DevCard = Types.DeepMutable<typeof DevCardStateSchema.Type>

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

export const RoadSchema = S.Struct({
	edgeId: S.Int,
	playerId: UserIdSchema,
})
export type Road = Types.DeepMutable<typeof RoadSchema.Type>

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

export type GameState = Types.DeepMutable<typeof GameStateSchema.Type>

export const PlayerPublicStateSchema = S.Struct({
	userId: UserIdSchema,
	displayName: S.String,
	color: S.String,
	resourceCount: S.Int,
	devCardCount: S.Int,
	victoryPoints: S.Int,
	victoryPointCards: S.optionalKey(S.Int),
	knightsPlayed: S.Int,
	longestRoad: S.Int,
})
export type PlayerPublicState = typeof PlayerPublicStateSchema.Type

const DevCardWireSchema = S.Struct({
	id: DevCardIdSchema,
	type: DevCardSchema,
	playable: S.Boolean,
})

export const PlayerPrivateStateSchema = S.Struct({
	hand: ResourceHandSchema,
	devCards: S.Array(DevCardWireSchema),
	productionStock: ProductionStockSchema,
	totalVictoryPoints: S.Int,
	actionLog: GameStateActionLogField,
})
export type PlayerPrivateState = typeof PlayerPrivateStateSchema.Type

const GAME_STATE_KEYS_NOT_IN_PUBLIC = [
	"playerStates",
	"currentPlayerIndex",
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
