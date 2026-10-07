import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { PlayerIdentity } from "@/shared/types/player-identity"
import { createServerFn } from "@tanstack/react-start"
import { getAgentByName } from "agents"
import * as S from "effect/Schema"
import { lobbyRegistryRpc } from "@/backend/durable-objects/lobby-registry-rpc"
import { cloudflareMiddleware, identityMiddleware } from "@/backend/middlewares"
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

async function joinGameRoom(env: Env, roomId: RoomId, identity: PlayerIdentity) {
	const room = await getAgentByName(env.GAME_ROOM, roomId)
	await unwrapRpc(
		room.join({
			displayName: identity.displayName,
			userId: identity.userId,
			image: identity.image,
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
		return lobbyRegistryRpc(context.env.LOBBY_REGISTRY).listRooms()
	})

export const createRoomFn = createServerFn({ method: "POST" })
	.middleware([identityMiddleware])
	.handler(async ({ context }) => {
		const name = `${context.identity.displayName}'s Room`
		const roomId = createRoomId()
		const room = await getAgentByName(context.env.GAME_ROOM, roomId)

		await unwrapRpc(
			room.create({
				roomId,
				name,
				hostId: context.identity.userId,
				hostName: context.identity.displayName,
				hostImage: context.identity.image,
			}),
			S.Void,
			LobbyRpcErrorSchema,
			"Failed to create room",
		)

		return roomId
	})

/** Joins a room and returns the viewer snapshot in one HTTP round trip. */
export const joinRoomBootstrapFn = createServerFn({ method: "POST" })
	.validator(
		S.Struct({
			roomId: RoomIdSchema,
		}).pipe(S.toStandardSchemaV1),
	)
	.middleware([identityMiddleware])
	.handler(async ({ context, data }) => {
		const room = await joinGameRoom(context.env, data.roomId, context.identity)
		const snapshot = await unwrapRpc(
			room.getSnapshot(context.identity.userId),
			ViewerSnapshotSchema,
			LobbyRpcErrorSchema,
			"Failed to load room snapshot",
		)
		return toViewerSnapshot(snapshot)
	})
