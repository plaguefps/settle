export {
	createEnvelope,
	decodeJSON,
	decodeMessage,
	MessagePayloadSchema,
	parseMessage,
	type MessageEnvelope,
	type RequestId,
} from "@/shared/game/protocol/envelope"
export type {
	CreateRoomParams,
	JoinRoomBody,
	PublicRoom,
	RegisterRoomBody,
	UnregisterRoomBody,
} from "@/shared/game/protocol/room-registry"
export { PublicRoomSchema, RegisterRoomBodySchema } from "@/shared/game/protocol/room-registry"
export type { NotifyBody, PendingReconnectRoom } from "@/shared/game/protocol/notifications"
export { PendingReconnectRoomSchema } from "@/shared/game/protocol/notifications"
export type { LobbyRegistryState, UserSessionState } from "@/shared/game/protocol/agent-state"
export { PlayActionErrorSchema, isPlayActionError } from "@/shared/game/protocol/play-action"
export type { PlayActionError } from "@/shared/game/protocol/play-action"
export { decodePlayerPrivateState } from "@/shared/game/protocol/decode-private-state"
export {
	decodeGameAction,
	decodeRoomSettings,
	GameActionSchema,
	parseGameAction,
	type GameAction,
} from "@/shared/game/protocol/actions"
export { BoardSnapshotSchema, ResourceHandSchema } from "@/shared/game/protocol/state/board"
export type { BoardSnapshot, ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
export { GameLogEntrySchema } from "@/shared/game/protocol/state/log"
export type { GameLogEntry } from "@/shared/game/protocol/state/log"
export { LobbyPlayerSchema, type LobbyPlayer } from "@/shared/game/protocol/state/lobby"
export {
	PartialRoomSettingsSchema,
	RoomSettingsSchema,
} from "@/shared/game/protocol/state/settings"
export type { RoomSettings } from "@/shared/game/protocol/state/settings"
export { TradeOfferSchema } from "@/shared/game/protocol/state/trading"
export type { TradeOffer } from "@/shared/game/protocol/state/trading"
export {
	BoardBuildingSchema,
	DevCardStateSchema,
	GamePublicStateSchema,
	GameStateSchema,
	PlayerPrivateStateSchema,
	PlayerPublicStateSchema,
	PlayerStateSchema,
	ProductionStockSchema,
	RoadBuildingPendingSchema,
	RoadSchema,
} from "@/shared/game/protocol/state/game"
export type {
	Building,
	DevCard,
	GamePublicState,
	GameState,
	PlayerPrivateState,
	PlayerPublicState,
	PlayerState,
	ProductionStock,
	Road,
	RoadBuildingPending,
} from "@/shared/game/protocol/state/game"
