import type { PlayerIdentity } from "@/shared/types/player-identity"
import { useNavigate } from "@tanstack/react-router"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Button } from "@/frontend/components/ui/button"
import { authClient } from "@/shared/lib/auth-client"
import { cn } from "@/shared/lib/utils"

type ProfileSummaryProps = {
	identity: PlayerIdentity
	email: string | null
	/** Extra actions rendered above the log-out button (e.g. View Full Profile). */
	actions?: ReactNode
}

/** Avatar, display name, blur-to-reveal email, and log out. */
export function ProfileSummary({ identity, email, actions }: ProfileSummaryProps) {
	const navigate = useNavigate()
	const [isSigningOut, setIsSigningOut] = useState(false)
	const [isEmailRevealed, setIsEmailRevealed] = useState(false)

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
		<div className="space-y-6">
			<div className="flex items-center gap-3">
				<Avatar size="lg">
					{identity.image ? <AvatarImage src={identity.image} alt={identity.displayName} /> : null}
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

			<div className="flex gap-2">
				{actions}
				<Button
					type="button"
					variant="destructive"
					className="min-w-0 flex-1"
					disabled={isSigningOut}
					onClick={() => void handleSignOut()}
				>
					{isSigningOut ? "Signing out…" : "Log out"}
				</Button>
			</div>
		</div>
	)
}
