import type {
	InvalidSettingsError,
	PlayerBannedFromRoomError,
	RoomFullError,
	RoomNotFoundError,
	RoomNotJoinableError,
} from "@/errors/lobby"
import type { AppSession } from "@/lib/session"
import { Result } from "better-result"
import { getCfEnv } from "@/cf-env"

/** Create room action. */
export async function createRoomAction(session: AppSession): Promise<string> {
	const name = `${session.user.name?.trim() || "User"}'s Room`
	const cfEnv = getCfEnv()
	const roomId = crypto.randomUUID().slice(0, 8)
	const room = cfEnv.GAME_ROOM.get(cfEnv.GAME_ROOM.idFromName(roomId))

	const wire = await room.create({
		roomId,
		name,
		hostId: session.user.id,
		hostName: session.user.name,
	})
	const created = Result.deserialize<void, InvalidSettingsError>(wire)
	if (Result.isError(created)) {
		throw new Error(created.error.message)
	}

	return roomId
}

/** Join room action. */
export async function joinRoomAction(session: AppSession, roomId: string) {
	const cfEnv = getCfEnv()
	const room = cfEnv.GAME_ROOM.get(cfEnv.GAME_ROOM.idFromName(roomId))

	const wire = await room.join({
		userId: session.user.id,
		displayName: session.user.name,
	})

	return Result.deserialize<
		void,
		RoomFullError | RoomNotFoundError | RoomNotJoinableError | PlayerBannedFromRoomError
	>(wire)
}
