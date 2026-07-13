/**
 * Guest identity is server-minted and stored in a signed httpOnly cookie (`settle-guest`).
 * The HMAC uses `BETTER_AUTH_SECRET`. Unsigned legacy cookies are ignored.
 */
import type { PlayerIdentity } from "@/shared/types/player-identity"
import { verifyGuestToken } from "@/shared/lib/guest-token"

export const GUEST_TOKEN_COOKIE = "settle-guest"
/** @deprecated Cleared on mint; no longer trusted. */
export const LEGACY_GUEST_ID_COOKIE = "settle-guest-id"
/** @deprecated Cleared on mint; no longer trusted. */
export const LEGACY_GUEST_NAME_COOKIE = "settle-guest-name"

export const GUEST_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365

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

/** Reads and verifies the signed guest identity cookie from a request. */
export async function getGuestIdentityFromRequest(
	request: Request,
	secret: string,
): Promise<PlayerIdentity | null> {
	const cookies = parseCookies(request.headers.get("cookie"))
	return verifyGuestToken(cookies[GUEST_TOKEN_COOKIE], secret)
}
