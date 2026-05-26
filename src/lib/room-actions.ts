import type { AppSession } from "@/lib/session"
import type { SerializedResult } from "better-result"
import { Result } from "better-result"
import { getCfEnv } from "@/cf-env"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { parseDoErrorResponse, serializeErr, serializeOk } from "@/errors/serialize"
import { gamePublicStateSchema } from "@/game/protocol/messages"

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

	const initRes = await stub.fetch(
		new Request("https://internal/init", {
			method: "POST",
			body: JSON.stringify({
				roomId,
				name,
				hostId: session.user.id,
				hostName: session.user.name,
			}),
		}),
	)
	if (!initRes.ok) {
		const error = await parseDoErrorResponse(initRes, new RoomNotFoundError({ roomId }))
		if (error._tag === "RoomNotFoundError") return serializeErr(error)
		return serializeErr(new RoomNotFoundError({ roomId }))
	}

	return serializeOk({ roomId })
}

export async function joinRoomAction(
	session: AppSession,
	roomId: string,
): Promise<SerializedResult<{ roomId: string }, RoomFullError | RoomNotFoundError>> {
	const cfEnv = getCfEnv()
	const roomDoId = cfEnv.GAME_ROOM.idFromName(roomId)
	const stub = cfEnv.GAME_ROOM.get(roomDoId)
	const res = await stub.fetch(
		new Request("https://internal/join", {
			method: "POST",
			body: JSON.stringify({
				userId: session.user.id,
				displayName: session.user.name,
			}),
		}),
	)

	if (!res.ok) {
		const error = await parseDoErrorResponse(res, new RoomNotFoundError({ roomId }))
		if (error._tag === "RoomFullError" || error._tag === "RoomNotFoundError") {
			return serializeErr(error)
		}
		return serializeErr(new RoomNotFoundError({ roomId }))
	}

	return serializeOk({ roomId })
}

export async function getRoomSnapshotAction(
	roomId: string,
): Promise<SerializedResult<unknown, RoomNotFoundError>> {
	const cfEnv = getCfEnv()
	const roomDoId = cfEnv.GAME_ROOM.idFromName(roomId)
	const stub = cfEnv.GAME_ROOM.get(roomDoId)
	const res = await stub.fetch(new Request("https://internal/snapshot"))
	if (!res.ok) {
		return serializeErr(new RoomNotFoundError({ roomId }))
	}

	const snapshot = await Result.tryPromise({
		try: async () => gamePublicStateSchema.parse(await res.json()),
		catch: () => new RoomNotFoundError({ roomId }),
	})
	if (Result.isError(snapshot)) return serializeErr(snapshot.error)
	return serializeOk(snapshot.value)
}
