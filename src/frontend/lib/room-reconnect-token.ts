import { decodeReconnectTokenOrNull, type ReconnectToken } from "@/shared/types/ids"

function storageKey(roomId: string): string {
	return `settle:room-reconnect:${roomId}`
}

/** Reads the per-tab reconnect token for a room, if any. */
export function loadRoomReconnectToken(roomId: string): ReconnectToken | null {
	if (!roomId || typeof sessionStorage === "undefined") return null
	const stored = sessionStorage.getItem(storageKey(roomId))
	if (!stored) return null
	return decodeReconnectTokenOrNull(stored)
}

/** Persists a server-minted reconnect token for the current tab. */
export function saveRoomReconnectToken(roomId: string, token: ReconnectToken): void {
	if (!roomId || typeof sessionStorage === "undefined") return
	sessionStorage.setItem(storageKey(roomId), token)
}

/** Clears the stored reconnect token after the session was superseded. */
export function clearRoomReconnectToken(roomId: string): void {
	if (!roomId || typeof sessionStorage === "undefined") return
	sessionStorage.removeItem(storageKey(roomId))
}

/** Decodes a `reconnect_token` event payload. */
export function decodeReconnectTokenPayload(payload: unknown): ReconnectToken | null {
	if (payload === null || typeof payload !== "object") return null
	if (!("token" in payload) || typeof payload.token !== "string") return null
	return decodeReconnectTokenOrNull(payload.token)
}
