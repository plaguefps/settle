import * as S from "effect/Schema"
import { PendingReconnectRoomSchema } from "./notifications"

/** WebSocket payload the user session pushes to that player's browsers. */
export const UserSessionSocketMessageSchema = S.Struct({
	pendingRoom: S.NullOr(PendingReconnectRoomSchema),
})

const UserSessionSocketMessageFromJsonSchema = S.fromJsonString(UserSessionSocketMessageSchema)

/** Decode a user-session WebSocket frame. Invalid frames are `None`. */
export const decodeUserSessionSocketMessage = S.decodeUnknownOption(
	UserSessionSocketMessageFromJsonSchema,
)

/** Encode the pending reconnect room for a user-session WebSocket frame. */
export const encodeUserSessionSocketMessage = S.encodeSync(UserSessionSocketMessageFromJsonSchema)
