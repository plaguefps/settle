import { asUserId, type UserId } from "@/shared/types/ids"
import { normalizeDisplayName } from "@/shared/utils/display-name"

export type PlayerIdentity = {
	userId: UserId
	displayName: string
	image: string | null
}

export type SessionIdentitySource = {
	user: {
		id: string
		name?: string | null
		image?: string | null
		email?: string | null
	}
}

export function identityFromSession(session: SessionIdentitySource): PlayerIdentity {
	return {
		userId: asUserId(session.user.id),
		displayName: normalizeDisplayName(session.user.name),
		image: session.user.image ?? null,
	}
}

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

export function pickPlayerIdentity(
	session: SessionIdentitySource | null | undefined,
	guest: PlayerIdentity | null | undefined,
): PlayerIdentity | null {
	if (session) return identityFromSession(session)
	if (guest?.userId.trim()) return guest
	return null
}
