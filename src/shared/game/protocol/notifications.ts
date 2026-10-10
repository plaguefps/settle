import * as S from "effect/Schema"
import { RoomIdSchema, type RoomId } from "../../types/ids"

export const PendingReconnectRoomSchema = S.Struct({
	roomId: RoomIdSchema,
	roomName: S.String,
})

export type PendingReconnectRoom = typeof PendingReconnectRoomSchema.Type

export type NotifyBody =
	| { type: "room_disconnected"; payload: PendingReconnectRoom }
	| { type: "room_reconnected"; payload: { roomId: RoomId } }
	| { type: "room_kicked"; payload: { roomId: RoomId } }
	| { type: "room_closed"; payload: { roomId: RoomId } }
