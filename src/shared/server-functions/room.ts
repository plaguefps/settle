import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { getAgentByName } from "agents"
import * as S from "effect/Schema"
import { identityMiddleware } from "@/backend/middlewares"
import { RoomIdSchema } from "@/shared/errors/lobby"

export const createRoomFn = createServerFn({ method: "POST" })
	.middleware([identityMiddleware])
	.handler(async ({ context }) => {
		const name = `${context.identity.displayName}'s Room`
		const roomId = crypto.randomUUID().slice(0, 8)
		const room = await getAgentByName(context.env.GAME_ROOM, roomId)

		await room.create({
			roomId,
			name,
			hostId: context.identity.userId,
			hostName: context.identity.displayName,
		})

		return roomId
	})

export const joinRoomFn = createServerFn({ method: "POST" })
	.inputValidator(
		S.Struct({
			roomId: RoomIdSchema,
			redirect: S.Boolean.pipe(S.optionalKey),
		}).pipe(S.toStandardSchemaV1),
	)
	.middleware([identityMiddleware])
	.handler(async ({ context, data }): Promise<string | undefined> => {
		const room = await getAgentByName(context.env.GAME_ROOM, data.roomId)
		await room.join({
			displayName: context.identity.displayName,
			userId: context.identity.userId,
		})

		if (data.redirect !== false) {
			throw redirect({ to: "/room/$roomId", params: { roomId: data.roomId } })
		}

		return undefined
	})

/** Loads public/private room state over HTTP (before the room WebSocket syncs). */
export const getRoomSnapshotFn = createServerFn({ method: "POST" })
	.inputValidator(
		S.Struct({
			roomId: RoomIdSchema,
		}).pipe(S.toStandardSchemaV1),
	)
	.middleware([identityMiddleware])
	.handler(async ({ context, data }) => {
		const room = await getAgentByName(context.env.GAME_ROOM, data.roomId)
		const snapshot = await room.getSnapshot(context.identity.userId)

		return {
			publicState: snapshot.publicState as GamePublicState,
			privateState: snapshot.privateState as PlayerPrivateState,
		}
	})
