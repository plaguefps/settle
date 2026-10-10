import * as S from "effect/Schema"
import { PendingReconnectRoomSchema } from "./notifications"

export const UserSessionSocketMessageSchema = S.Struct({
	pendingRoom: S.NullOr(PendingReconnectRoomSchema),
})

const UserSessionSocketMessageFromJsonSchema = S.fromJsonString(UserSessionSocketMessageSchema)

export const decodeUserSessionSocketMessage = S.decodeUnknownOption(
	UserSessionSocketMessageFromJsonSchema,
)

export const encodeUserSessionSocketMessage = S.encodeSync(UserSessionSocketMessageFromJsonSchema)
