import type { NotifyBody } from "@/shared/game/protocol"
import type { ClaimMode } from "@/shared/game/protocol/claim-mode"
import type { RoomId, UserId } from "@/shared/types/ids"
import { getAgentByName } from "agents"
import { Effect, Schema } from "effect"
import { isBotUserId } from "@/shared/game/bots/bot-player"
import { asLobbyRpcError, LobbyRpcErrorSchema, unwrapRpc, type LobbyRpcError } from "@/shared/rpc"

/** Posts a session notification to the player's `UserSession` agent. */
export function notifyUserSession(env: Env, userId: UserId, body: NotifyBody) {
	if (isBotUserId(userId)) return Effect.void
	if (!env.USER_SESSION) return Effect.void

	return Effect.promise(async () => {
		const stub = await getAgentByName(env.USER_SESSION, userId)
		return stub.notify(body)
	})
}

/** Claims active-room membership on the player's `UserSession` agent. */
export function claimUserRoom(
	env: Env,
	userId: UserId,
	roomId: RoomId,
	roomName: string,
	mode: ClaimMode,
): Effect.Effect<void, LobbyRpcError> {
	if (isBotUserId(userId)) return Effect.void
	if (!env.USER_SESSION) return Effect.void

	return Effect.tryPromise({
		try: async () => {
			const stub = await getAgentByName(env.USER_SESSION, userId)
			await unwrapRpc(
				stub.claimRoom({ roomId, roomName, mode }),
				Schema.Void,
				LobbyRpcErrorSchema,
				"Failed to claim room membership",
			)
		},
		catch: asLobbyRpcError,
	})
}

/** Releases active-room membership when it matches this room. */
export function releaseUserRoom(
	env: Env,
	userId: UserId,
	roomId: RoomId,
): Effect.Effect<void, LobbyRpcError> {
	if (isBotUserId(userId)) return Effect.void
	if (!env.USER_SESSION) return Effect.void

	return Effect.tryPromise({
		try: async () => {
			const stub = await getAgentByName(env.USER_SESSION, userId)
			await unwrapRpc(
				stub.releaseRoom({ roomId }),
				Schema.Void,
				LobbyRpcErrorSchema,
				"Failed to release room membership",
			)
		},
		catch: asLobbyRpcError,
	})
}

/**
 * Clears pending reconnect and releases active-room membership for the given users.
 * Used when a match finishes or the room is destroyed.
 */
export function dissolveReconnectMembership(env: Env, roomId: RoomId, userIds: readonly UserId[]) {
	return Effect.forEach(userIds, userId =>
		Effect.gen(function* () {
			yield* notifyUserSession(env, userId, { type: "room_closed", payload: { roomId } })
			yield* releaseUserRoom(env, userId, roomId)
		}),
	)
}
