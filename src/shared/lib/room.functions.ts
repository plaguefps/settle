import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { getAgentByName } from "agents"
import { env } from "cloudflare:workers"
import * as S from "effect/Schema"
import { RoomIdSchema } from "@/shared/errors/lobby"
import { authMiddleware } from "@/shared/lib/auth-middleware"

export const createRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.handler(async ({ context }) => {
		const name = `${context.session.user.name?.trim() || "User"}'s Room`
		const roomId = crypto.randomUUID().slice(0, 8)
		const room = await getAgentByName(env.GAME_ROOM, roomId)

		await room.create({
			roomId,
			name,
			hostId: context.session.user.id,
			hostName: context.session.user.name,
		})

		return roomId
	})

export const joinRoomFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.inputValidator(
		S.Struct({
			roomId: RoomIdSchema,
			redirect: S.Boolean.pipe(S.optionalKey),
		}).pipe(S.toStandardSchemaV1),
	)
	.handler(async ({ context, data }): Promise<string | undefined> => {
		const room = await getAgentByName(env.GAME_ROOM, data.roomId)
		await room.join({
			displayName: context.session.user.name,
			userId: context.session.user.id,
		})

		if (data.redirect !== false) {
			throw redirect({ to: "/room/$roomId", params: { roomId: data.roomId } })
		}

		return undefined
	})

/** Loads public/private room state over HTTP (before the room WebSocket syncs). */
export const getRoomSnapshotFn = createServerFn({ method: "POST" })
	.middleware([authMiddleware])
	.inputValidator(
		S.Struct({
			roomId: RoomIdSchema,
		}).pipe(S.toStandardSchemaV1),
	)
	.handler(async ({ context, data }) => {
		const room = await getAgentByName(env.GAME_ROOM, data.roomId)
		const snapshot = await room.getSnapshot(context.session.user.id)

		return {
			publicState: snapshot.publicState as GamePublicState,
			privateState: snapshot.privateState as PlayerPrivateState,
		}
	})
