import { useQuery } from "@tanstack/react-query"
import { guestIdentityQueryOptions } from "@/frontend/queries/guest-identity"
import { authClient } from "@/shared/lib/auth-client"
import {
	identityFromSession,
	type PlayerIdentity,
	type SessionIdentitySource,
} from "@/shared/types/player-identity"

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

export type AuthenticatedPlayerIdentity = Extract<
	UsePlayerIdentityResult,
	{ kind: "authenticated" }
>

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

export type GuestPlayerIdentity = Extract<UsePlayerIdentityResult, { kind: "guest" }>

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

export function usePlayerIdentity(): UsePlayerIdentityResult {
	const { data: session, isPending } = authClient.useSession()
	const guestQuery = useQuery({
		...guestIdentityQueryOptions(),
		enabled: !isPending && !session,
	})

	if (isPending) {
		return loadingState
	}

	if (session) {
		return authenticatedIdentityFromSession(session)
	}

	if (!guestQuery.data) {
		return loadingState
	}

	return {
		phase: "ready",
		kind: "guest",
		identity: guestQuery.data,
		isReady: true,
		isAuthenticated: false,
		isGuest: true,
	}
}
