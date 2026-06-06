import { useEffect, useState } from "react"
import { authClient } from "@/shared/lib/auth-client"
import { getOrCreateGuestIdentity } from "@/shared/lib/guest-identity"
import { identityFromSession, type PlayerIdentity } from "@/shared/types/player-identity"

/** Result of resolving the active player identity on the client. */
export type UsePlayerIdentityResult = {
	identity: PlayerIdentity | null
	isReady: boolean
}

/** Returns the signed-in user or a stable guest identity for anonymous play. */
export function usePlayerIdentity(): UsePlayerIdentityResult {
	const { data: session, isPending } = authClient.useSession()
	const [guestIdentity, setGuestIdentity] = useState<PlayerIdentity | null>(null)

	useEffect(() => {
		if (isPending || session) {
			setGuestIdentity(null)
			return
		}
		setGuestIdentity(getOrCreateGuestIdentity())
	}, [isPending, session])

	if (isPending) {
		return { identity: null, isReady: false }
	}

	if (session) {
		return {
			identity: identityFromSession(session),
			isReady: true,
		}
	}

	if (!guestIdentity) {
		return { identity: null, isReady: false }
	}

	return {
		identity: guestIdentity,
		isReady: true,
	}
}
