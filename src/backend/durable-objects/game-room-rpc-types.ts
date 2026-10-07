import type { CreateRoomParams, GameAction, JoinRoomBody } from "../../shared/game/protocol"
import type { LobbyVoidRpcWire, PlayActionRpcWire, ViewerSnapshotRpcWire } from "../../shared/rpc"
import type { UserId } from "../../shared/types/ids"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import type * as Effect from "effect/Effect"

/** Schemaless RPC surface of {@link GameRoom}. */
export type GameRoomRpc = {
	create: (params: CreateRoomParams) => Effect.Effect<LobbyVoidRpcWire, never, RuntimeContext>
	join: (params: JoinRoomBody) => Effect.Effect<LobbyVoidRpcWire, never, RuntimeContext>
	getSnapshot: (viewerUserId: UserId) => Effect.Effect<ViewerSnapshotRpcWire, never, RuntimeContext>
	playAction: (input: {
		action: GameAction
		userId: UserId
	}) => Effect.Effect<PlayActionRpcWire, never, RuntimeContext>
}
