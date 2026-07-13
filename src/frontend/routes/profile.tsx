import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { toast } from "sonner"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { useRequireAuthenticated } from "@/frontend/hooks/use-auth-route-guard"
import { authClient } from "@/shared/lib/auth-client"
import { cn } from "@/shared/lib/utils"

export const Route = createFileRoute("/profile")({
	component: ProfilePage,
})

function ProfilePage() {
	const navigate = useNavigate()
	const identity = useRequireAuthenticated()
	const { data: session } = authClient.useSession()
	const [isSigningOut, setIsSigningOut] = useState(false)
	const [isEmailRevealed, setIsEmailRevealed] = useState(false)

	if (!identity) {
		return null
	}

	const email = session?.user.email ?? null

	async function handleSignOut() {
		setIsSigningOut(true)

		const { error } = await authClient.signOut()

		if (error) {
			setIsSigningOut(false)
			toast.error(error.message)
			return
		}

		void navigate({ to: "/" })
	}

	return (
		<div className="page-atmosphere min-h-screen">
			<header className="flex items-center justify-between px-4 py-4 sm:px-6">
				<Link to="/" className="text-sm font-medium text-muted-foreground hover:text-foreground">
					← Back to lobby
				</Link>
			</header>

			<main className="mx-auto w-full max-w-md animate-page-enter px-4 pb-12">
				<Card className="surface-glass shadow-none">
					<CardHeader>
						<CardTitle className="text-2xl tracking-tight">Profile</CardTitle>
					</CardHeader>
					<CardContent className="space-y-6">
						<div className="flex items-center gap-3">
							<Avatar size="lg">
								{identity.image ? (
									<AvatarImage src={identity.image} alt={identity.displayName} />
								) : null}
								<AvatarFallback className="bg-primary/15 text-lg font-semibold text-primary">
									{identity.displayName.charAt(0).toUpperCase()}
								</AvatarFallback>
							</Avatar>
							<div className="min-w-0">
								<p className="truncate font-medium">{identity.displayName}</p>
								{email ? (
									<button
										type="button"
										disabled={isEmailRevealed}
										aria-label={isEmailRevealed ? email : "Reveal email address"}
										className={cn(
											"truncate text-left text-sm text-muted-foreground",
											isEmailRevealed
												? "cursor-default"
												: "cursor-pointer blur-xs select-none hover:text-foreground",
										)}
										onClick={() => setIsEmailRevealed(true)}
									>
										{email}
									</button>
								) : null}
							</div>
						</div>

						<Button
							type="button"
							variant="destructive"
							className="w-full"
							disabled={isSigningOut}
							onClick={() => void handleSignOut()}
						>
							{isSigningOut ? "Signing out…" : "Log out"}
						</Button>
					</CardContent>
				</Card>
			</main>
		</div>
	)
}
