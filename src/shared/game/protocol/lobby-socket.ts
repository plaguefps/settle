import * as S from "effect/Schema"
import { PublicRoomSchema } from "./room-registry"

export const LobbySocketMessageSchema = S.Struct({
	rooms: S.Array(PublicRoomSchema),
})

const LobbySocketMessageFromJsonSchema = S.fromJsonString(LobbySocketMessageSchema)

export const decodeLobbySocketMessage = S.decodeUnknownOption(LobbySocketMessageFromJsonSchema)

export const encodeLobbySocketMessage = S.encodeSync(LobbySocketMessageFromJsonSchema)
