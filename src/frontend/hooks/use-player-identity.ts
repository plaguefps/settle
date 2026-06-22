import { useSyncExternalStore } from "react"
import { authClient } from "@/shared/lib/auth-client"
import { getOrCreateGuestIdentity } from "@/shared/lib/guest-identity"
import {
	identityFromSession,
	type PlayerIdentity,
	type SessionIdentitySource,
} from "@/shared/types/player-identity"

/** Client auth + play identity resolution. */
export type UsePlayerIdentityResult =
	| {
			phase: "loading"
			identity: null
			isReady: false
			isAuthenticated: false
			isGuest: false
	  }
	| {
			phase: "ready"
			kind: "authenticated"
			identity: PlayerIdentity
			isReady: true
			isAuthenticated: true
			isGuest: false
	  }
	| {
			phase: "ready"
			kind: "guest"
			identity: PlayerIdentity
			isReady: true
			isAuthenticated: false
			isGuest: true
	  }

/** Ready state for a signed-in player. */
export type AuthenticatedPlayerIdentity = Extract<
	UsePlayerIdentityResult,
	{ kind: "authenticated" }
>

/** Narrows identity state to a signed-in player. */
export function isAuthenticatedIdentity(
	state: UsePlayerIdentityResult,
): state is AuthenticatedPlayerIdentity {
	return state.phase === "ready" && state.kind === "authenticated"
}

function authenticatedIdentityFromSession(
	session: SessionIdentitySource,
): AuthenticatedPlayerIdentity {
	return {
		phase: "ready",
		kind: "authenticated",
		identity: identityFromSession(session),
		isReady: true,
		isAuthenticated: true,
		isGuest: false,
	}
}

/** Ready state for a guest player. */
export type GuestPlayerIdentity = Extract<UsePlayerIdentityResult, { kind: "guest" }>

/** Narrows identity state to a guest player. */
export function isGuestIdentity(state: UsePlayerIdentityResult): state is GuestPlayerIdentity {
	return state.phase === "ready" && state.kind === "guest"
}

const loadingState: UsePlayerIdentityResult = {
	phase: "loading",
	identity: null,
	isReady: false,
	isAuthenticated: false,
	isGuest: false,
}

let cachedGuestIdentity: PlayerIdentity | null = null

function subscribeGuestIdentity(_onStoreChange: () => void): () => void {
	return () => {}
}

function getGuestIdentitySnapshot(): PlayerIdentity | null {
	cachedGuestIdentity ??= getOrCreateGuestIdentity()
	return cachedGuestIdentity
}

/** Returns the signed-in user or a stable guest identity for anonymous play. */
export function usePlayerIdentity(): UsePlayerIdentityResult {
	const { data: session, isPending } = authClient.useSession()
	const guestIdentity = useSyncExternalStore(
		subscribeGuestIdentity,
		() => (isPending || session ? null : getGuestIdentitySnapshot()),
		() => null,
	)

	if (isPending) {
		return loadingState
	}

	if (session) {
		return authenticatedIdentityFromSession(session)
	}

	if (!guestIdentity) {
		return loadingState
	}

	return {
		phase: "ready",
		kind: "guest",
		identity: guestIdentity,
		isReady: true,
		isAuthenticated: false,
		isGuest: true,
	}
}
