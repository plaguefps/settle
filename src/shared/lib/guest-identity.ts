/**
 * Guest identity is client-minted and stored in unsigned cookies (`settle-guest-id`,
 * `settle-guest-name`). The server trusts those values as-is — no signature, expiry
 * validation beyond max-age, or `guest-` prefix check. Acceptable for anonymous
 * prototype play; authenticated sessions take precedence when present.
 */
import { identityFromGuest, type PlayerIdentity } from "@/shared/types/player-identity"

const GUEST_ID_KEY = "settle-guest-id"
const GUEST_NAME_KEY = "settle-guest-name"

function parseCookies(cookieHeader: string | null): Record<string, string> {
	if (!cookieHeader) return {}
	const cookies: Record<string, string> = {}
	for (const part of cookieHeader.split(";")) {
		const trimmed = part.trim()
		if (!trimmed) continue
		const separator = trimmed.indexOf("=")
		if (separator === -1) continue
		const key = trimmed.slice(0, separator)
		const value = trimmed.slice(separator + 1)
		cookies[key] = decodeURIComponent(value)
	}
	return cookies
}

function guestIdentityFromCookies(cookieHeader: string | null): PlayerIdentity | null {
	const cookies = parseCookies(cookieHeader)
	return identityFromGuest(cookies[GUEST_ID_KEY] ?? "", cookies[GUEST_NAME_KEY])
}

/** Reads guest identity from request cookies when no auth session is present. */
export function getGuestIdentityFromRequest(request: Request): PlayerIdentity | null {
	return guestIdentityFromCookies(request.headers.get("cookie"))
}

/** Creates or loads guest identity and mirrors it to cookies for server calls. */
export function getOrCreateGuestIdentity(): PlayerIdentity {
	let userId = localStorage.getItem(GUEST_ID_KEY)
	if (!userId) {
		userId = `guest-${crypto.randomUUID()}`
		localStorage.setItem(GUEST_ID_KEY, userId)
	}

	let displayName = localStorage.getItem(GUEST_NAME_KEY)
	if (!displayName) {
		displayName = `Guest${userId.slice(-4)}`
		localStorage.setItem(GUEST_NAME_KEY, displayName)
	}

	const identity = identityFromGuest(userId, displayName)
	if (!identity) {
		throw new Error("Failed to create guest identity")
	}

	const maxAge = 60 * 60 * 24 * 365
	document.cookie = `${GUEST_ID_KEY}=${identity.userId}; path=/; max-age=${maxAge}; SameSite=Lax`
	document.cookie = `${GUEST_NAME_KEY}=${encodeURIComponent(identity.displayName)}; path=/; max-age=${maxAge}; SameSite=Lax`
	return identity
}
