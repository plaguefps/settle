import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { isAuthenticatedIdentity, usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { authClient } from "@/shared/lib/auth-client"
import { cn } from "@/shared/lib/utils"

export const Route = createFileRoute("/profile")({
	component: ProfilePage,
})

function ProfilePage() {
	const navigate = useNavigate()
	const identityState = usePlayerIdentity()
	const { data: session } = authClient.useSession()
	const [isSigningOut, setIsSigningOut] = useState(false)
	const [isEmailRevealed, setIsEmailRevealed] = useState(false)

	useEffect(() => {
		if (identityState.phase === "ready" && identityState.kind === "guest") {
			void navigate({ to: "/" })
		}
	}, [identityState, navigate])

	if (!isAuthenticatedIdentity(identityState)) {
		return null
	}

	const { identity } = identityState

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
		<div className="min-h-screen bg-background px-4 py-8">
			<div className="mx-auto w-full max-w-md space-y-4">
				<Link
					to="/"
					className="text-sm text-muted-foreground hover:text-foreground hover:underline"
				>
					← Back to lobby
				</Link>

				<Card>
					<CardHeader>
						<CardTitle>Profile</CardTitle>
					</CardHeader>
					<CardContent className="space-y-6">
						<div className="flex items-center gap-3">
							<Avatar size="lg">
								{identity.image ? (
									<AvatarImage src={identity.image} alt={identity.displayName} />
								) : null}
								<AvatarFallback className="text-lg font-semibold">
									{identity.displayName.charAt(0).toUpperCase()}
								</AvatarFallback>
							</Avatar>
							<div className="min-w-0">
								<p className="truncate font-medium">{identity.displayName}</p>
								{session?.user.email ? (
									<button
										type="button"
										disabled={isEmailRevealed}
										aria-label={isEmailRevealed ? session.user.email : "Reveal email address"}
										className={cn(
											"truncate text-left text-sm text-muted-foreground",
											isEmailRevealed
												? "cursor-default"
												: "cursor-pointer blur-xs select-none hover:text-foreground",
										)}
										onClick={() => setIsEmailRevealed(true)}
									>
										{session.user.email}
									</button>
								) : null}
							</div>
						</div>

						<div className="space-y-2">
							<h2 className="text-sm font-medium">Preferences</h2>
							<p className="text-sm text-muted-foreground">
								Account settings will appear here in a future update.
							</p>
						</div>

						<Button
							type="button"
							variant="outline"
							className="w-full"
							disabled={isSigningOut}
							onClick={() => void handleSignOut()}
						>
							{isSigningOut ? "Signing out…" : "Log out"}
						</Button>
					</CardContent>
				</Card>
			</div>
		</div>
	)
}
