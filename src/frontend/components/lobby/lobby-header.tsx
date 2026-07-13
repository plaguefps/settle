import type { PlayerIdentity } from "@/shared/types/player-identity"
import { Link } from "@tanstack/react-router"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Button } from "@/frontend/components/ui/button"
import {
	isAuthenticatedIdentity,
	isGuestIdentity,
	type UsePlayerIdentityResult,
} from "@/frontend/hooks/use-player-identity"

type LobbyHeaderProps = {
	identityState: UsePlayerIdentityResult
}

/** Top app bar for the lobby with branding and auth affordances. */
export function LobbyHeader({ identityState }: LobbyHeaderProps) {
	return (
		<header className="sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-xl">
			<div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
				<Link to="/" className="group flex items-baseline gap-2 no-underline">
					<span className="text-3xl leading-none font-bold tracking-tight text-primary transition-colors group-hover:text-primary/90">
						Settle
					</span>
				</Link>
				<div className="flex items-center gap-2 sm:gap-3">
					{isAuthenticatedIdentity(identityState) ? (
						<AuthenticatedUserMenu identity={identityState.identity} />
					) : isGuestIdentity(identityState) ? (
						<GuestAuthPrompt identity={identityState.identity} />
					) : null}
				</div>
			</div>
		</header>
	)
}

function AuthenticatedUserMenu({ identity }: { identity: PlayerIdentity }) {
	return (
		<Link
			to="/profile"
			className="flex items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-muted/60"
		>
			<Avatar size="sm">
				{identity.image ? <AvatarImage src={identity.image} alt={identity.displayName} /> : null}
				<AvatarFallback className="bg-primary/15 text-xs font-semibold text-primary">
					{identity.displayName.charAt(0).toUpperCase()}
				</AvatarFallback>
			</Avatar>
			<span className="hidden text-sm font-medium sm:inline">{identity.displayName}</span>
		</Link>
	)
}

function GuestAuthPrompt({ identity }: { identity: PlayerIdentity }) {
	return (
		<div className="flex items-center gap-2 sm:gap-3">
			<span className="hidden text-sm text-muted-foreground sm:inline">{identity.displayName}</span>
			<Link to="/login">
				<Button type="button" size="sm">
					Log in
				</Button>
			</Link>
		</div>
	)
}
