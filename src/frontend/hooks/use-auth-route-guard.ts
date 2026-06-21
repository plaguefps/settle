import { useNavigate } from "@tanstack/react-router"
import { useEffect } from "react"
import {
	shouldRedirectAuthSessionGate,
	type AuthSessionGateMode,
} from "@/shared/auth/auth-session-gate"
import { authClient } from "@/shared/lib/auth-client"
import { identityFromSession, type PlayerIdentity } from "@/shared/types/player-identity"

type AuthSessionGateOptions = {
	mode: AuthSessionGateMode
	redirectTo?: string
}

function useAuthSessionGate({ mode, redirectTo = "/" }: AuthSessionGateOptions) {
	const navigate = useNavigate()
	const { data: session, isPending } = authClient.useSession()
	const hasSession = Boolean(session)
	const shouldRedirect = shouldRedirectAuthSessionGate(isPending, hasSession, mode)

	useEffect(() => {
		if (shouldRedirect) {
			void navigate({ to: redirectTo })
		}
	}, [shouldRedirect, navigate, redirectTo])

	return { session, isPending, shouldRedirect }
}

/** Redirects authenticated users away from guest-only routes such as login. */
export function useRedirectIfAuthenticated(redirectTo = "/"): boolean {
	const { isPending, shouldRedirect } = useAuthSessionGate({
		mode: "require-guest",
		redirectTo,
	})

	return !isPending && !shouldRedirect
}

/** Redirects unauthenticated users away from session-only routes such as profile. */
export function useRequireAuthenticated(redirectTo = "/"): PlayerIdentity | null {
	const { session, isPending, shouldRedirect } = useAuthSessionGate({
		mode: "require-session",
		redirectTo,
	})

	if (isPending || shouldRedirect || !session) {
		return null
	}

	return identityFromSession(session)
}
