import type { AppSession } from "@/lib/session"
import type { SerializedResult } from "better-result"
import { Result } from "better-result"
import { getCfEnv } from "@/cf-env"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { deserializeDoRpc, serializeErr, serializeOk } from "@/errors/serialize"
import {
	createRoomParamsSchema,
	gamePublicStateSchema,
	joinRoomBodySchema,
} from "@/game/protocol/messages"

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

	const params = createRoomParamsSchema.parse({
		roomId,
		name,
		hostId: session.user.id,
		hostName: session.user.name,
	})

	await stub.create(params)

	return serializeOk({ roomId })
}

export async function joinRoomAction(
	session: AppSession,
	roomId: string,
): Promise<SerializedResult<{ roomId: string }, RoomFullError | RoomNotFoundError>> {
	const cfEnv = getCfEnv()
	const roomDoId = cfEnv.GAME_ROOM.idFromName(roomId)
	const stub = cfEnv.GAME_ROOM.get(roomDoId)

	const params = joinRoomBodySchema.parse({
		userId: session.user.id,
		displayName: session.user.name,
	})

	const wire = await stub.join(params)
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
): Promise<SerializedResult<unknown, RoomNotFoundError>> {
	const cfEnv = getCfEnv()
	const roomDoId = cfEnv.GAME_ROOM.idFromName(roomId)
	const stub = cfEnv.GAME_ROOM.get(roomDoId)

	const wire = await stub.snapshot()
	const deserialized = deserializeDoRpc<unknown, RoomNotFoundError>(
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

	const snapshot = await Result.tryPromise({
		try: async () => gamePublicStateSchema.parse(deserialized.value),
		catch: () => new RoomNotFoundError({ roomId }),
	})
	if (Result.isError(snapshot)) return serializeErr(snapshot.error)
	return serializeOk(snapshot.value)
}
