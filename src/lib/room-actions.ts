import type { GamePublicState, PublicRoom } from "@/game/protocol/messages"
import { getAgentByName } from "agents"
import { Result, type SerializedResult } from "better-result"
import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { NotAuthenticatedError } from "@/errors/auth"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { appErrorFromRpc, serializeErr, serializeOk } from "@/errors/serialize"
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

	const initResult = await Result.tryPromise({
		try: () =>
			room.initRoom({
				roomId,
				name,
				hostId: session.user.id,
				hostName: session.user.name ?? "Host",
			}),
		catch: error => appErrorFromRpc(error, new RoomNotFoundError({ roomId })),
	})
	if (Result.isError(initResult)) {
		const error = initResult.error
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

	const joinResult = await Result.tryPromise({
		try: () =>
			room.joinPlayer({
				userId: session.user.id,
				displayName: session.user.name ?? "Player",
			}),
		catch: error => appErrorFromRpc(error, new RoomNotFoundError({ roomId })),
	})
	if (Result.isError(joinResult)) {
		const error = joinResult.error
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

	const snapshotResult = await Result.tryPromise({
		try: () => room.getSnapshot(),
		catch: error => appErrorFromRpc(error, new RoomNotFoundError({ roomId })),
	})
	if (Result.isError(snapshotResult)) {
		const error = snapshotResult.error
		if (error._tag === "RoomNotFoundError") return serializeErr(error)
		return serializeErr(new RoomNotFoundError({ roomId }))
	}

	const parsed = gamePublicStateSchema.safeParse(snapshotResult.value)
	if (!parsed.success) {
		return serializeErr(new RoomNotFoundError({ roomId }))
	}
	return serializeOk(parsed.data)
}
