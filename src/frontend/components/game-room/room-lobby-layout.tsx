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
		<div className="flex h-screen flex-col overflow-hidden bg-game-ocean text-primary-foreground">
			<header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-game-rail px-4 py-2">
				<div className="flex min-w-0 items-center gap-3">
					<Link to="/" className="shrink-0 text-sm text-primary-foreground/80 hover:text-white">
						← Lobby
					</Link>
					<h1 className="truncate text-lg font-bold">{roomName}</h1>
					<Badge
						className={cn(
							"shrink-0 border-transparent",
							connected
								? "bg-green-600/80 hover:bg-green-600/80"
								: "bg-red-600/80 hover:bg-red-600/80",
						)}
					>
						{connected ? "Connected" : "Reconnecting…"}
					</Badge>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<span className="text-sm text-primary-foreground/70">Waiting room</span>
					<RoomMenuButton className="text-primary-foreground/90 hover:bg-white/10 hover:text-white" />
				</div>
			</header>

			<main className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto p-6">
				<div className="w-full max-w-3xl">{children}</div>
			</main>
		</div>
	)
}
