import * as S from "effect/Schema"
import { RoomIdSchema } from "@/shared/errors/lobby"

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
	| { type: "room_reconnected"; payload: { roomId: string } }
	| { type: "room_kicked"; payload: { roomId: string } }
	| { type: "room_closed"; payload: { roomId: string } }
