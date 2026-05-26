import type { AppSession } from "@/lib/session"
import type { SerializedResult } from "better-result"
import { Result } from "better-result"
import { getCfEnv } from "@/cf-env"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { deserializeDoRpc, serializeErr, serializeOk } from "@/errors/serialize"
import type { GamePublicState } from "@/game/protocol/messages"

export function defaultRoomName(userName: string | null | undefined): string {
	const base = userName?.trim() || "User"
	return `${base}'s Room`
}

export async function createRoomAction(
	session: AppSession,
): Promise<SerializedResult<{ roomId: string }, RoomNotFoundError>> {
	const name = defaultRoomName(session.user.name)
	const cfEnv = getCfEnv()
	const roomId = crypto.randomUUID().slice(0, 8)
	const roomDoId = cfEnv.GAME_ROOM.idFromName(roomId)
	const stub = cfEnv.GAME_ROOM.get(roomDoId)

	await stub.create({
		roomId,
		name,
		hostId: session.user.id,
		hostName: session.user.name,
	})

	return serializeOk({ roomId })
}

export async function joinRoomAction(
	session: AppSession,
	roomId: string,
): Promise<SerializedResult<{ roomId: string }, RoomFullError | RoomNotFoundError>> {
	const cfEnv = getCfEnv()
	const roomDoId = cfEnv.GAME_ROOM.idFromName(roomId)
	const stub = cfEnv.GAME_ROOM.get(roomDoId)

	const wire = await stub.join({
		userId: session.user.id,
		displayName: session.user.name,
	})
	const result = deserializeDoRpc<void, RoomFullError | RoomNotFoundError>(
		wire,
		new RoomNotFoundError({ roomId }),
	)
	if (Result.isError(result)) {
		if (result.error._tag === "RoomFullError" || result.error._tag === "RoomNotFoundError") {
			return serializeErr(result.error)
		}
		return serializeErr(new RoomNotFoundError({ roomId }))
	}

	return serializeOk({ roomId })
}

export async function getRoomSnapshotAction(
	roomId: string,
): Promise<SerializedResult<GamePublicState, RoomNotFoundError>> {
	const cfEnv = getCfEnv()
	const roomDoId = cfEnv.GAME_ROOM.idFromName(roomId)
	const stub = cfEnv.GAME_ROOM.get(roomDoId)

	const wire = await stub.snapshot()
	const deserialized = deserializeDoRpc<GamePublicState, RoomNotFoundError>(
		wire,
		new RoomNotFoundError({ roomId }),
	)
	if (Result.isError(deserialized)) {
		return serializeErr(
			deserialized.error._tag === "RoomNotFoundError"
				? deserialized.error
				: new RoomNotFoundError({ roomId }),
		)
	}

	return serializeOk(deserialized.value)
}
