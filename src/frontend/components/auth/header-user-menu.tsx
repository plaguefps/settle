import type { PlayerIdentity } from "@/shared/types/player-identity"
import { Link } from "@tanstack/react-router"
import { ProfileDialog } from "@/frontend/components/profile/profile-dialog"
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
				return <ProfileDialog identity={identityState.identity} />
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
