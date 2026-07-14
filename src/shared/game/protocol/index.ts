export {
	createEnvelope,
	decodeJSON,
	decodeMessage,
	MessagePayloadSchema,
	parseMessage,
	type MessageEnvelope,
} from "@/shared/game/protocol/envelope"
export type { RequestId } from "@/shared/types/ids"
export type { ClaimMode } from "@/shared/game/protocol/claim-mode"
export { ClaimModeSchema } from "@/shared/game/protocol/claim-mode"
export type {
	CreateRoomParams,
	JoinRoomBody,
	PublicRoom,
	RegisterRoomBody,
	UnregisterRoomBody,
} from "@/shared/game/protocol/room-registry"
export { PublicRoomSchema, RegisterRoomBodySchema } from "@/shared/game/protocol/room-registry"
export type {
	NotifyBody,
	PendingReconnectRoom,
	RoomRef,
} from "@/shared/game/protocol/notifications"
export { PendingReconnectRoomSchema, RoomRefSchema } from "@/shared/game/protocol/notifications"
export {
	decodeReconnectTokenPayload,
	RECONNECT_SUPERSEDED_CLOSE_CODE,
	RECONNECT_SUPERSEDED_REASON,
	ReconnectTokenPayloadSchema,
	type ReconnectTokenPayload,
} from "@/shared/game/protocol/reconnect"
export type { LobbyRegistryState, UserSessionState } from "@/shared/game/protocol/agent-state"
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
