import type { PublicRoom } from "@/game/protocol/messages"
import type { SerializedResult } from "better-result"

async function readResult<T, E>(response: Response): Promise<SerializedResult<T, E>> {
	return response.json() as Promise<SerializedResult<T, E>>
}

export async function listPublicRooms(): Promise<SerializedResult<PublicRoom[], never>> {
	const response = await fetch("/api/rooms")
	return readResult(response)
}

export async function createRoom(
	name: string,
): Promise<SerializedResult<{ roomId: string }, { tag: string; message?: string }>> {
	const response = await fetch("/api/rooms", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ name }),
	})
	return readResult(response)
}

export async function joinRoom(
	roomId: string,
): Promise<SerializedResult<{ roomId: string }, { tag: string }>> {
	const response = await fetch(`/api/rooms/${roomId}/join`, {
		method: "POST",
	})
	return readResult(response)
}

export async function getRoomSnapshot(
	roomId: string,
): Promise<SerializedResult<unknown, { tag: string; message?: string }>> {
	const response = await fetch(`/api/rooms/${roomId}/snapshot`)
	return readResult(response)
}
