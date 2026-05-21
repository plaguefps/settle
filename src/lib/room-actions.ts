import { getCfEnv } from "@/cf-env"
import { createDb } from "@/db"
import { NotAuthenticatedError } from "@/errors/auth"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { serializeErr, serializeOk } from "@/errors/serialize"
import type { PublicRoom } from "@/game/protocol/messages"
import { createAuth } from "@/lib/auth"
import type { SerializedResult } from "better-result"

export async function getSessionFromRequest(request: Request) {
	const cfEnv = getCfEnv()
	const auth = createAuth(createDb(cfEnv.DB))
	return auth.api.getSession({ headers: request.headers })
}

export async function listPublicRoomsAction(): Promise<SerializedResult<PublicRoom[], never>> {
	try {
		const cfEnv = getCfEnv()
		const registryId = cfEnv.LOBBY_REGISTRY.idFromName("global")
		const stub = cfEnv.LOBBY_REGISTRY.get(registryId)
		const res = await stub.fetch(new Request("https://internal/list"))
		if (!res.ok) return serializeOk([])
		const rooms = (await res.json()) as PublicRoom[]
		return serializeOk(rooms)
	} catch {
		return serializeOk([])
	}
}

export async function createRoomAction(
	request: Request,
	name: string,
): Promise<SerializedResult<{ roomId: string }, NotAuthenticatedError | RoomNotFoundError>> {
	const session = await getSessionFromRequest(request)
	if (!session?.user) {
		return serializeErr(new NotAuthenticatedError({ message: "Sign in required" }))
	}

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
		return serializeErr(new RoomNotFoundError({ roomId }))
	}

	return serializeOk({ roomId })
}

export async function joinRoomAction(
	request: Request,
	roomId: string,
): Promise<SerializedResult<{ roomId: string }, NotAuthenticatedError | RoomFullError | RoomNotFoundError>> {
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
		const raw = await res.text()
		let body: { error: { tag: string; roomId?: string; maxPlayers?: number } }
		try {
			body = JSON.parse(raw) as typeof body
		} catch {
			return serializeErr(new RoomNotFoundError({ roomId }))
		}
		const { tag: wireTag, roomId: errRoomId, maxPlayers } = body.error
		const tag = wireTag ?? (body.error as { _tag?: string })._tag
		if (tag === "RoomFullError" && errRoomId && maxPlayers) {
			return serializeErr(new RoomFullError({ roomId: errRoomId, maxPlayers }))
		}
		if (tag === "RoomNotFoundError" && errRoomId) {
			return serializeErr(new RoomNotFoundError({ roomId: errRoomId }))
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
	const snapshot = await res.json()
	return serializeOk(snapshot)
}
