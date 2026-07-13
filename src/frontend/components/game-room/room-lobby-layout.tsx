import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { RoomMenuButton } from "@/frontend/components/game-room/room-menu-button"
import { Badge } from "@/frontend/components/ui/badge"
import { cn } from "@/shared/lib/utils"

type RoomLobbyLayoutProps = {
	roomName: string
	connected: boolean
	children: ReactNode
}

/** Full-screen layout for the pre-game room lobby (no board or game rails). */
export function RoomLobbyLayout({ roomName, connected, children }: RoomLobbyLayoutProps) {
	return (
		<div className="page-atmosphere flex h-screen flex-col overflow-hidden">
			<header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 bg-background/75 px-4 py-3 backdrop-blur-xl sm:px-6">
				<div className="flex min-w-0 items-center gap-3">
					<Link
						to="/"
						className="shrink-0 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
					>
						← Lobby
					</Link>
					<div className="hidden h-4 w-px bg-border sm:block" />
					<h1 className="truncate text-lg font-bold tracking-tight">{roomName}</h1>
					<Badge
						variant="outline"
						className={cn(
							"shrink-0 border-transparent font-medium",
							connected ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive",
						)}
					>
						{connected ? "Connected" : "Reconnecting…"}
					</Badge>
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					<span className="mr-1 hidden text-sm text-muted-foreground sm:inline">Waiting room</span>
					<RoomMenuButton />
				</div>
			</header>

			<main className="flex min-h-0 flex-1 animate-page-enter overflow-y-auto p-4 sm:p-6 lg:p-8">
				<div className="mx-auto w-full max-w-6xl">{children}</div>
			</main>
		</div>
	)
}
