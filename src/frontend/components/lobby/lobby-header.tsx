import type { PlayerIdentity } from "@/shared/types/player-identity"
import { Link } from "@tanstack/react-router"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Button } from "@/frontend/components/ui/button"
import {
	isAuthenticatedIdentity,
	type UsePlayerIdentityResult,
} from "@/frontend/hooks/use-player-identity"

type LobbyHeaderProps = {
	identityState: UsePlayerIdentityResult
}

/** Top app bar for the lobby with branding and auth affordances. */
export function LobbyHeader({ identityState }: LobbyHeaderProps) {
	return (
		<header className="flex min-h-14 items-center justify-between px-4 sm:px-6">
			<h1 className="text-3xl leading-none font-bold text-primary">Settle</h1>
			{isAuthenticatedIdentity(identityState) ? (
				<AuthenticatedUserMenu identity={identityState.identity} />
			) : identityState.phase === "ready" && identityState.kind === "guest" ? (
				<GuestAuthPrompt identity={identityState.identity} />
			) : null}
		</header>
	)
}

function AuthenticatedUserMenu({ identity }: { identity: PlayerIdentity }) {
	return (
		<div className="flex items-center gap-2">
			<Avatar size="sm">
				{identity.image ? <AvatarImage src={identity.image} alt={identity.displayName} /> : null}
				<AvatarFallback className="text-xs font-semibold">
					{identity.displayName.charAt(0).toUpperCase()}
				</AvatarFallback>
			</Avatar>
			<span className="text-sm font-medium">{identity.displayName}</span>
		</div>
	)
}

function GuestAuthPrompt({ identity }: { identity: PlayerIdentity }) {
	return (
		<div className="flex items-center gap-3">
			<span className="text-sm text-muted-foreground">{identity.displayName}</span>
			<Link to="/login">
				<Button type="button" variant="outline">
					Log in
				</Button>
			</Link>
			<Link to="/signup">
				<Button type="button">Sign up</Button>
			</Link>
		</div>
	)
}
