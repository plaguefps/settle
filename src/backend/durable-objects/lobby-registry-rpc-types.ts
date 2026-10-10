import type {
	PublicRoom,
	RegisterRoomBody,
	UnregisterRoomBody,
} from "../../shared/game/protocol/room-registry"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import type * as Effect from "effect/Effect"

export type LobbyRegistryRpc = {
	register: (body: RegisterRoomBody) => Effect.Effect<void, never, RuntimeContext>
	unregister: (body: UnregisterRoomBody) => Effect.Effect<void, never, RuntimeContext>
	listRooms: () => Effect.Effect<PublicRoom[], never, RuntimeContext>
}
