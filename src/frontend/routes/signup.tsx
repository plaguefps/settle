import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useEffect } from "react"
import { AuthForm } from "@/frontend/components/auth/auth-form"
import { isAuthenticatedIdentity, usePlayerIdentity } from "@/frontend/hooks/use-player-identity"

/** Route. */
export const Route = createFileRoute("/signup")({
	component: SignupPage,
})

function SignupPage() {
	const navigate = useNavigate()
	const identityState = usePlayerIdentity()

	useEffect(() => {
		if (isAuthenticatedIdentity(identityState)) {
			void navigate({ to: "/" })
		}
	}, [identityState, navigate])

	if (isAuthenticatedIdentity(identityState)) {
		return null
	}

	return <AuthForm mode="signup" />
}
