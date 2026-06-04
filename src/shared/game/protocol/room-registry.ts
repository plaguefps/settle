import * as S from "effect/Schema"
import { RoomIdSchema } from "@/shared/errors/lobby"
import { RoomSettingsSchema } from "@/shared/game/protocol/state/settings"

/** Row in the public room browser (no secrets). */
export const PublicRoomSchema = S.Struct({
	roomId: RoomIdSchema,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
})

/** Inferred {@link PublicRoomSchema}. */
export type PublicRoom = typeof PublicRoomSchema.Type

/** Arguments for creating a new game room Durable Object. */
export type CreateRoomParams = {
	roomId: string
	name: string
	hostId: string
	hostName: string
}

/** POST body when a user joins an existing room. */
export type JoinRoomBody = {
	userId: string
	displayName: string
}

/** Payload sent to the public room list when a lobby opens. */
export const RegisterRoomBodySchema = S.Struct({
	roomId: RoomIdSchema,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
})

/** Inferred {@link RegisterRoomBodySchema}. */
export type RegisterRoomBody = typeof RegisterRoomBodySchema.Type

/** Payload sent to remove a room from the public list. */
export type UnregisterRoomBody = {
	roomId: string
}
