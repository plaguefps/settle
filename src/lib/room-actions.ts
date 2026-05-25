import type { GamePublicState, PublicRoom } from "@/game/protocol/messages"
import { getAgentByName } from "agents"
import { Result, type SerializedResult } from "better-result"
import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { NotAuthenticatedError } from "@/errors/auth"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { parseDoErrorResponse, serializeErr, serializeOk } from "@/errors/serialize"
import { gamePublicStateSchema } from "@/game/protocol/messages"
import { createAuth } from "@/lib/auth"

export async function getSessionFromRequest(request: Request) {
	const cfEnv = getCfEnv()
	const auth = createAuth(createDb(cfEnv.DB))
	return auth.api.getSession({ headers: request.headers })
}

export async function listPublicRoomsAction(): Promise<SerializedResult<PublicRoom[], never>> {
	const cfEnv = getCfEnv()
	const listResult = await Result.tryPromise(async () => {
		const registry = await getAgentByName(cfEnv.LOBBY_REGISTRY, "global")
		return registry.listPublicRooms()
	})
	if (Result.isError(listResult)) return serializeOk([])

	return serializeOk(listResult.value)
}

export function defaultRoomName(userName: string | null | undefined): string {
	const base = userName?.trim() || "User"
	return `${base}'s Room`
}

export async function createRoomAction(
	request: Request,
): Promise<SerializedResult<{ roomId: string }, NotAuthenticatedError | RoomNotFoundError>> {
	const session = await getSessionFromRequest(request)
	if (!session?.user) {
		return serializeErr(new NotAuthenticatedError({ message: "Sign in required" }))
	}

	const name = defaultRoomName(session.user.name)
	const cfEnv = getCfEnv()
	const roomId = crypto.randomUUID().slice(0, 8)
	const room = await getAgentByName(cfEnv.GAME_ROOM, roomId)

	const initRes = await room.fetch(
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
	request: Request,
	roomId: string,
): Promise<
	SerializedResult<{ roomId: string }, NotAuthenticatedError | RoomFullError | RoomNotFoundError>
> {
	const session = await getSessionFromRequest(request)
	if (!session?.user) {
		return serializeErr(new NotAuthenticatedError({ message: "Sign in required" }))
	}

	const cfEnv = getCfEnv()
	const room = await getAgentByName(cfEnv.GAME_ROOM, roomId)
	const res = await room.fetch(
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
): Promise<SerializedResult<GamePublicState, RoomNotFoundError>> {
	const cfEnv = getCfEnv()
	const room = await getAgentByName(cfEnv.GAME_ROOM, roomId)
	const res = await room.fetch(new Request("https://internal/snapshot"))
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
