import { createFileRoute } from "@tanstack/react-router"
import { useEffect } from "react"
import { AuthForm } from "@/frontend/components/auth/auth-form"
import { useRedirectIfAuthenticated } from "@/frontend/hooks/use-auth-route-guard"
import { clearOAuthAttempt } from "@/shared/lib/auth-provider-storage"

/** Route. */
export const Route = createFileRoute("/login")({
	component: LoginPage,
})

function LoginPage() {
	const showLogin = useRedirectIfAuthenticated()

	useEffect(() => {
		if (!showLogin) {
			return
		}

		clearOAuthAttempt()
	}, [showLogin])

	if (!showLogin) {
		return null
	}

	return <AuthForm />
}
