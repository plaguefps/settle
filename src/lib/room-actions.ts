import type { AppSession } from "@/lib/session"
import type { ResultDeserializationError } from "better-result"
import { Result } from "better-result"
import { getCfEnv } from "@/cf-env"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import type { GamePublicState } from "@/game/protocol/messages"

export async function createRoomAction(session: AppSession): Promise<string> {
	const name = `${session.user.name?.trim() || "User"}'s Room`
	const cfEnv = getCfEnv()
	const roomId = crypto.randomUUID().slice(0, 8)
	const room = cfEnv.GAME_ROOM.get(cfEnv.GAME_ROOM.idFromName(roomId))

	await room.create({
		roomId,
		name,
		hostId: session.user.id,
		hostName: session.user.name,
	})

	return roomId
}

export async function joinRoomAction(
	session: AppSession,
	roomId: string,
): Promise<Result<string, RoomFullError | RoomNotFoundError | ResultDeserializationError>> {
	const cfEnv = getCfEnv()
	const room = cfEnv.GAME_ROOM.get(cfEnv.GAME_ROOM.idFromName(roomId))

	const wire = await room.join({
		userId: session.user.id,
		displayName: session.user.name,
	})

	return Result.deserialize<void, RoomFullError | RoomNotFoundError>(wire).map(() => roomId)
}

export async function getRoomSnapshotAction(
	roomId: string,
): Promise<Result<GamePublicState, RoomNotFoundError | ResultDeserializationError>> {
	const cfEnv = getCfEnv()
	const room = cfEnv.GAME_ROOM.get(cfEnv.GAME_ROOM.idFromName(roomId))

	const wire = await room.snapshot()
	return Result.deserialize<GamePublicState, RoomNotFoundError>(wire)
}
