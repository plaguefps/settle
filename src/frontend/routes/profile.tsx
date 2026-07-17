import { createFileRoute, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router"
import { ProfileSummary } from "@/frontend/components/profile/profile-summary"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { useRequireAuthenticated } from "@/frontend/hooks/use-auth-route-guard"
import { authClient } from "@/shared/lib/auth-client"

export const Route = createFileRoute("/profile")({
	component: ProfilePage,
})

function ProfilePage() {
	const router = useRouter()
	const navigate = useNavigate()
	const canGoBack = useCanGoBack()
	const identity = useRequireAuthenticated()
	const { data: session } = authClient.useSession()

	if (!identity) {
		return null
	}

	const email = session?.user.email ?? null

	function handleBack() {
		if (canGoBack) {
			router.history.back()
			return
		}
		void navigate({ to: "/" })
	}

	return (
		<div className="page-atmosphere min-h-screen">
			<header className="flex items-center justify-between px-4 py-4 sm:px-6">
				<button
					type="button"
					onClick={handleBack}
					className="text-sm font-medium text-muted-foreground hover:text-foreground"
				>
					← Back
				</button>
			</header>

			<main className="mx-auto w-full max-w-md animate-page-enter px-4 pb-12">
				<Card className="surface-glass shadow-none">
					<CardHeader>
						<CardTitle className="text-2xl tracking-tight">Profile</CardTitle>
					</CardHeader>
					<CardContent>
						<ProfileSummary identity={identity} email={email} />
					</CardContent>
				</Card>
			</main>
		</div>
	)
}
