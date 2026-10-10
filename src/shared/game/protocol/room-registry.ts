import * as S from "effect/Schema"
import { RoomIdSchema, type RoomId, type UserId } from "../../types/ids"
import { RoomSettingsSchema } from "./state/settings"

export const PublicRoomSchema = S.Struct({
	roomId: RoomIdSchema,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
})

export type PublicRoom = typeof PublicRoomSchema.Type

export type CreateRoomParams = {
	roomId: RoomId
	name: string
	hostId: UserId
	hostName: string
	hostImage?: string | null
}

export type JoinRoomBody = {
	userId: UserId
	displayName: string
	image?: string | null
}

export const RegisterRoomBodySchema = S.Struct({
	roomId: RoomIdSchema,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
})

export type RegisterRoomBody = typeof RegisterRoomBodySchema.Type

export type UnregisterRoomBody = {
	roomId: RoomId
}
