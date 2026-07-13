import { createServerFn } from "@tanstack/react-start"
import { deleteCookie, getRequest, setCookie } from "@tanstack/react-start/server"
import { cloudflareMiddleware } from "@/backend/middlewares"
import {
	GUEST_COOKIE_MAX_AGE_SECONDS,
	GUEST_TOKEN_COOKIE,
	LEGACY_GUEST_ID_COOKIE,
	LEGACY_GUEST_NAME_COOKIE,
	getGuestIdentityFromRequest,
} from "@/shared/lib/guest-identity"
import { mintGuestIdentity, signGuestToken } from "@/shared/lib/guest-token"

function guestCookieOptions(secure: boolean) {
	return {
		httpOnly: true,
		path: "/",
		sameSite: "lax" as const,
		secure,
		maxAge: GUEST_COOKIE_MAX_AGE_SECONDS,
	}
}

function clearLegacyGuestCookies(secure: boolean) {
	const options = { path: "/", secure }
	deleteCookie(LEGACY_GUEST_ID_COOKIE, options)
	deleteCookie(LEGACY_GUEST_NAME_COOKIE, options)
}

/** Ensures a signed guest cookie exists and returns the guest identity (for anonymous play). */
export const ensureGuestIdentityFn = createServerFn({ method: "POST" })
	.middleware([cloudflareMiddleware])
	.handler(async ({ context }) => {
		const request = getRequest()
		const existing = await getGuestIdentityFromRequest(request, context.env.BETTER_AUTH_SECRET)
		if (existing) return existing

		const identity = mintGuestIdentity()
		const token = await signGuestToken(identity, context.env.BETTER_AUTH_SECRET)
		const secure = context.env.BETTER_AUTH_URL.startsWith("https://")
		setCookie(GUEST_TOKEN_COOKIE, token, guestCookieOptions(secure))
		clearLegacyGuestCookies(secure)
		return identity
	})
