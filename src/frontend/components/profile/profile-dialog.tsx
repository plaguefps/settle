import type { PlayerIdentity } from "@/shared/types/player-identity"
import { Link } from "@tanstack/react-router"
import { ProfileSummary } from "@/frontend/components/profile/profile-summary"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Button } from "@/frontend/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/frontend/components/ui/dialog"
import { authClient } from "@/shared/lib/auth-client"

type ProfileDialogProps = {
	identity: PlayerIdentity
}

/** Header avatar trigger that opens a compact profile dialog. */
export function ProfileDialog({ identity }: ProfileDialogProps) {
	const { data: session } = authClient.useSession()
	const email = session?.user.email ?? null

	return (
		<Dialog>
			<DialogTrigger
				render={
					<button
						type="button"
						className="flex items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-muted/60"
					/>
				}
			>
				<Avatar size="sm">
					{identity.image ? <AvatarImage src={identity.image} alt={identity.displayName} /> : null}
					<AvatarFallback className="bg-primary/15 text-xs font-semibold text-primary">
						{identity.displayName.charAt(0).toUpperCase()}
					</AvatarFallback>
				</Avatar>
				<span className="hidden text-sm font-medium sm:inline">{identity.displayName}</span>
			</DialogTrigger>
			<DialogContent className="sm:max-w-sm">
				<DialogHeader>
					<DialogTitle>Profile</DialogTitle>
				</DialogHeader>
				<ProfileSummary
					identity={identity}
					email={email}
					actions={
						<Button className="min-w-0 flex-1" render={<Link to="/profile" />}>
							View Full Profile
						</Button>
					}
				/>
			</DialogContent>
		</Dialog>
	)
}
