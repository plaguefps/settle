import * as S from "effect/Schema"
import { RoomIdSchema, type RoomId } from "@/shared/types/ids"

/** Room the user can return to after leaving the game WebSocket. */
export const PendingReconnectRoomSchema = S.Struct({
	roomId: RoomIdSchema,
	roomName: S.String,
})

/** Inferred {@link PendingReconnectRoomSchema}. */
export type PendingReconnectRoom = typeof PendingReconnectRoomSchema.Type

/** User-session notification pushed over the user WebSocket. */
export type NotifyBody =
	| { type: "room_disconnected"; payload: PendingReconnectRoom }
	| { type: "room_reconnected"; payload: { roomId: RoomId } }
	| { type: "room_kicked"; payload: { roomId: RoomId } }
	| { type: "room_closed"; payload: { roomId: RoomId } }
