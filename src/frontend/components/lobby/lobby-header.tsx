import { Link } from "@tanstack/react-router"
import { HeaderUserMenu } from "@/frontend/components/auth/header-user-menu"

/** Top app bar for the lobby with branding and auth affordances. */
export function LobbyHeader() {
	return (
		<header className="sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-xl">
			<div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
				<Link to="/" className="group flex items-baseline gap-2 no-underline">
					<span className="text-3xl leading-none font-bold tracking-tight text-primary transition-colors group-hover:text-primary/90">
						Settle
					</span>
				</Link>
				<div className="flex items-center gap-2 sm:gap-3">
					<HeaderUserMenu />
				</div>
			</div>
		</header>
	)
}
