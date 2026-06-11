import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { Badge } from "@/frontend/components/ui/badge"
import { cn } from "@/shared/lib/utils"
import { UtilityRail } from "./utility-rail"

type GameRoomLayoutProps = {
	roomName: string
	connected: boolean
	phase: string
	board: ReactNode
	rightRail: ReactNode
}

/** UI for game room layout. */
export function GameRoomLayout({
	roomName,
	connected,
	phase,
	board,
	rightRail,
}: GameRoomLayoutProps) {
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
				<span className="shrink-0 text-sm text-primary-foreground/70 capitalize">{phase}</span>
			</header>

			<div className="flex min-h-0 flex-1 items-stretch">
				<UtilityRail />
				{board}
				{rightRail}
			</div>
		</div>
	)
}
