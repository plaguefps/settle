import type { PublicRoom } from "@/game/protocol/messages"
import { Result, type SerializedResult } from "better-result"
import { z } from "zod"
import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { NotAuthenticatedError } from "@/errors/auth"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { parseDoErrorResponse, serializeErr, serializeOk } from "@/errors/serialize"
import { gamePublicStateSchema, publicRoomSchema } from "@/game/protocol/messages"
import { createAuth } from "@/lib/auth"

export async function getSessionFromRequest(request: Request) {
	const cfEnv = getCfEnv()
	const auth = createAuth(createDb(cfEnv.DB))
	return auth.api.getSession({ headers: request.headers })
}

export async function listPublicRoomsAction(): Promise<SerializedResult<PublicRoom[], never>> {
	const cfEnv = getCfEnv()
	const registryId = cfEnv.LOBBY_REGISTRY.idFromName("global")
	const stub = cfEnv.LOBBY_REGISTRY.get(registryId)

	const fetchResult = await Result.tryPromise(() =>
		stub.fetch(new Request("https://internal/list")),
	)
	if (Result.isError(fetchResult)) return serializeOk([])

	const res = fetchResult.value
	if (!res.ok) return serializeOk([])

	const roomsResult = await Result.tryPromise(async () =>
		z.array(publicRoomSchema).parse(await res.json()),
	)
	if (Result.isError(roomsResult)) return serializeOk([])

	return serializeOk(roomsResult.value)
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
