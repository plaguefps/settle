import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { cn } from "@/lib/utils"
import { UtilityRail } from "./utility-rail"

type GameRoomLayoutProps = {
	roomName: string
	connected: boolean
	phase: string
	board: ReactNode
	rightRail: ReactNode
	errors?: ReactNode
}

export function GameRoomLayout({
	roomName,
	connected,
	phase,
	board,
	rightRail,
	errors,
}: GameRoomLayoutProps) {
	return (
		<div className="flex h-screen flex-col overflow-hidden bg-game-ocean text-primary-foreground">
			<header className="flex shrink-0 items-center justify-between border-b border-game-gold-muted/40 bg-game-rail/95 px-4 py-2 backdrop-blur-sm">
				<div className="flex min-w-0 items-center gap-3">
					<Link
						to="/"
						className="shrink-0 font-game-display text-sm tracking-wide text-primary-foreground/80 hover:text-game-gold"
					>
						← Lobby
					</Link>
					<h1 className="truncate font-game-display text-lg font-bold tracking-wide">{roomName}</h1>
					<span
						className={cn(
							"shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
							connected ? "bg-green-700/90 text-white" : "bg-red-700/90 text-white",
						)}
					>
						{connected ? "Connected" : "Reconnecting…"}
					</span>
				</div>
				<span className="shrink-0 rounded-md border border-game-gold-muted/30 bg-game-panel/40 px-2.5 py-0.5 font-game-display text-sm tracking-wide text-primary-foreground/90 capitalize">
					{phase}
				</span>
			</header>

			{errors && <div className="shrink-0 space-y-2 px-4 pt-2">{errors}</div>}

			<div className="flex min-h-0 flex-1 items-stretch">
				<UtilityRail />
				{board}
				{rightRail}
			</div>
		</div>
	)
}
