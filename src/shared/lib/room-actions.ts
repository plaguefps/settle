import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { AppSession } from "@/shared/lib/session"
import { env } from "cloudflare:workers"

export type RoomSnapshot = {
	publicState: GamePublicState
	privateState: PlayerPrivateState | null
}
/** Create room action. */
export async function createRoomAction(session: AppSession): Promise<string> {
	const name = `${session.user.name?.trim() || "User"}'s Room`
	const roomId = crypto.randomUUID().slice(0, 8)
	const room = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(roomId))

	await room.create({
		roomId,
		name,
		hostId: session.user.id,
		hostName: session.user.name,
	})

	return roomId
}

/** Join room action. */
export async function joinRoomAction(session: AppSession, roomId: string): Promise<void> {
	const room = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(roomId))

	await room.join({
		userId: session.user.id,
		displayName: session.user.name,
	})
}

/** Fetches the current room snapshot for a seated player. */
export async function getRoomSnapshotAction(
	session: AppSession,
	roomId: string,
): Promise<RoomSnapshot> {
	const room = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(roomId))
	const snapshot = await room.getSnapshot(session.user.id)
	return JSON.parse(JSON.stringify(snapshot)) as RoomSnapshot
}
