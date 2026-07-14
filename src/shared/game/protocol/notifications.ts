import * as S from "effect/Schema"
import { RoomIdSchema, type RoomId } from "@/shared/types/ids"

/** Shared room identity used for active membership and reconnect offers. */
export const RoomRefSchema = S.Struct({
	roomId: RoomIdSchema,
	roomName: S.String,
})

/** Inferred {@link RoomRefSchema}. */
export type RoomRef = typeof RoomRefSchema.Type

/**
 * Room offered for reconnect after soft-disconnect.
 * Same shape as {@link RoomRef}; prefer `RoomRef` for active membership.
 */
export type PendingReconnectRoom = RoomRef

/** @see RoomRefSchema */
export const PendingReconnectRoomSchema = RoomRefSchema

/** User-session notification pushed over the user WebSocket. */
export type NotifyBody =
	| { type: "room_disconnected"; payload: PendingReconnectRoom }
	| { type: "room_reconnected"; payload: { roomId: RoomId } }
	| { type: "room_kicked"; payload: { roomId: RoomId } }
	| { type: "room_closed"; payload: { roomId: RoomId } }
