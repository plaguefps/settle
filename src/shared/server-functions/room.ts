import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { PlayerIdentity } from "@/shared/types/player-identity"
import { createServerFn } from "@tanstack/react-start"
import { getAgentByName } from "agents"
import * as S from "effect/Schema"
import { cloudflareMiddleware, identityMiddleware } from "@/backend/middlewares"
import { ClaimModeSchema, type ClaimMode } from "@/shared/game/protocol/claim-mode"
import { LobbyRpcErrorSchema, unwrapRpc, ViewerSnapshotSchema } from "@/shared/rpc"
import { RoomIdSchema, createRoomId, type RoomId } from "@/shared/types/ids"

function toViewerSnapshot(snapshot: { publicState: unknown; privateState: unknown }): {
	publicState: GamePublicState
	privateState: PlayerPrivateState
} {
	return {
		publicState: snapshot.publicState as GamePublicState,
		privateState: snapshot.privateState as PlayerPrivateState,
	}
}

async function joinGameRoom(env: Env, roomId: RoomId, identity: PlayerIdentity, mode: ClaimMode) {
	const room = await getAgentByName(env.GAME_ROOM, roomId)
	await unwrapRpc(
		room.join({
			displayName: identity.displayName,
			userId: identity.userId,
			image: identity.image,
			mode,
		}),
		S.Void,
		LobbyRpcErrorSchema,
		"Failed to join room",
	)
	return room
}

/** Loads the public room browser list over HTTP (before the lobby WebSocket syncs). */
export const listPublicRoomsFn = createServerFn({ method: "GET" })
	.middleware([cloudflareMiddleware])
	.handler(async ({ context }) => {
		const registry = await getAgentByName(context.env.LOBBY_REGISTRY, "global")
		return registry.listRooms()
	})

export const createRoomFn = createServerFn({ method: "POST" })
	.inputValidator(
		S.Struct({
			mode: S.optionalKey(ClaimModeSchema),
		}).pipe(S.toStandardSchemaV1),
	)
	.middleware([identityMiddleware])
	.handler(async ({ context, data }) => {
		const name = `${context.identity.displayName}'s Room`
		const roomId = createRoomId()
		const room = await getAgentByName(context.env.GAME_ROOM, roomId)
		const mode = data.mode ?? "exclusive"

		await unwrapRpc(
			room.create({
				roomId,
				name,
				hostId: context.identity.userId,
				hostName: context.identity.displayName,
				hostImage: context.identity.image,
				mode,
			}),
			S.Void,
			LobbyRpcErrorSchema,
			"Failed to create room",
		)

		return roomId
	})

/** Joins a room and returns the viewer snapshot in one HTTP round trip. */
export const joinRoomBootstrapFn = createServerFn({ method: "POST" })
	.inputValidator(
		S.Struct({
			roomId: RoomIdSchema,
			mode: S.optionalKey(ClaimModeSchema),
		}).pipe(S.toStandardSchemaV1),
	)
	.middleware([identityMiddleware])
	.handler(async ({ context, data }) => {
		const mode = data.mode ?? "exclusive"
		const room = await joinGameRoom(context.env, data.roomId, context.identity, mode)
		const snapshot = await unwrapRpc(
			room.getSnapshot(context.identity.userId),
			ViewerSnapshotSchema,
			LobbyRpcErrorSchema,
			"Failed to load room snapshot",
		)
		return toViewerSnapshot(snapshot)
	})
