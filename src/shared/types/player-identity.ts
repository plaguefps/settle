import { asUserId, type UserId } from "@/shared/types/ids"
import { normalizeDisplayName } from "@/shared/utils/display-name"

/** Identity used to join rooms and connect to game agents. */
export type PlayerIdentity = {
	userId: UserId
	displayName: string
	image: string | null
}

/** Minimal session shape for building a player identity. */
export type SessionIdentitySource = {
	user: {
		id: string
		name?: string | null
		image?: string | null
		email?: string | null
	}
}

/** Builds identity from an authenticated session. */
export function identityFromSession(session: SessionIdentitySource): PlayerIdentity {
	return {
		userId: asUserId(session.user.id),
		displayName: normalizeDisplayName(session.user.name),
		image: session.user.image ?? null,
	}
}

/** Builds identity from guest fields, or null when the id is empty or not guest-prefixed. */
export function identityFromGuest(
	userId: string,
	displayName?: string | null,
): PlayerIdentity | null {
	const trimmedUserId = userId.trim()
	if (!trimmedUserId.startsWith("guest-")) return null
	return {
		userId: asUserId(trimmedUserId),
		displayName: displayName?.trim() || "Guest",
		image: null,
	}
}

/** Resolves identity with session taking precedence over guest cookies. */
export function pickPlayerIdentity(
	session: SessionIdentitySource | null | undefined,
	guest: PlayerIdentity | null | undefined,
): PlayerIdentity | null {
	if (session) return identityFromSession(session)
	if (guest?.userId.trim()) return guest
	return null
}
