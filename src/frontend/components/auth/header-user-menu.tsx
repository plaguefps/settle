import type { PlayerIdentity } from "@/shared/types/player-identity"
import { Link } from "@tanstack/react-router"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Button, buttonVariants } from "@/frontend/components/ui/button"
import {
	isAuthenticatedIdentity,
	isGuestIdentity,
	usePlayerIdentity,
} from "@/frontend/hooks/use-player-identity"
import { cn } from "@/shared/lib/utils"

/** Account control for app headers (profile link or guest login prompt). */
export function HeaderUserMenu() {
	const identityState = usePlayerIdentity()

	switch (identityState.phase) {
		case "loading":
			return <GuestAuthPromptSkeleton />
		case "ready":
			if (isAuthenticatedIdentity(identityState)) {
				return <AuthenticatedUserMenu identity={identityState.identity} />
			}
			if (isGuestIdentity(identityState)) {
				return <GuestAuthPrompt identity={identityState.identity} />
			}
			{
				const _exhaustive: never = identityState
				return _exhaustive
			}
		default: {
			const _exhaustive: never = identityState
			return _exhaustive
		}
	}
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

function GuestAuthPromptSkeleton() {
	return (
		<div role="status" aria-label="Loading account" className="flex items-center gap-2 sm:gap-3">
			<span
				className="hidden animate-pulse rounded-md bg-muted text-sm text-transparent sm:inline"
				aria-hidden
			>
				Guest0000
			</span>
			<span
				className={cn(
					buttonVariants({ size: "sm" }),
					"animate-pulse border-transparent bg-muted text-transparent",
				)}
				aria-hidden
			>
				Log in
			</span>
		</div>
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
