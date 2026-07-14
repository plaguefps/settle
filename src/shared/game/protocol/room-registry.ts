import type { ClaimMode } from "@/shared/game/protocol/claim-mode"
import * as S from "effect/Schema"
import { RoomSettingsSchema } from "@/shared/game/protocol/state/settings"
import { RoomIdSchema, type RoomId, type UserId } from "@/shared/types/ids"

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
	roomId: RoomId
	name: string
	hostId: UserId
	hostName: string
	hostImage?: string | null
	/** Leave any other claimed room before creating this one. */
	mode: ClaimMode
}

/** POST body when a user joins an existing room. */
export type JoinRoomBody = {
	userId: UserId
	displayName: string
	image?: string | null
	/** Leave any other claimed room before joining this one. */
	mode: ClaimMode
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
	roomId: RoomId
}
