import * as S from "effect/Schema"
import { PublicRoomSchema } from "@/shared/game/protocol/room-registry"

/** WebSocket payload the lobby registry pushes to every browser. */
export const LobbySocketMessageSchema = S.Struct({
	rooms: S.Array(PublicRoomSchema),
})

const LobbySocketMessageFromJsonSchema = S.fromJsonString(LobbySocketMessageSchema)

/** Decode a lobby registry WebSocket frame. Invalid frames are `None`. */
export const decodeLobbySocketMessage = S.decodeUnknownOption(LobbySocketMessageFromJsonSchema)

/** Encode the public room list for a lobby registry WebSocket frame. */
export const encodeLobbySocketMessage = S.encodeSync(LobbySocketMessageFromJsonSchema)
