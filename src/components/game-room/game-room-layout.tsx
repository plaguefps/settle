import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { UtilityRail } from "./utility-rail"
import { cn } from "@/lib/utils"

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
		<div className="h-screen flex flex-col bg-game-ocean text-primary-foreground overflow-hidden">
			<header className="shrink-0 flex items-center justify-between px-4 py-2 bg-game-rail border-b border-white/10">
				<div className="flex items-center gap-3 min-w-0">
					<Link
						to="/"
						className="text-sm text-primary-foreground/80 hover:text-white shrink-0"
					>
						← Lobby
					</Link>
					<h1 className="text-lg font-bold truncate">{roomName}</h1>
					<span
						className={cn(
							"text-xs px-2 py-0.5 rounded-full shrink-0",
							connected ? "bg-green-600/80" : "bg-red-600/80",
						)}
					>
						{connected ? "Connected" : "Reconnecting…"}
					</span>
				</div>
				<span className="text-sm capitalize text-primary-foreground/70 shrink-0">{phase}</span>
			</header>

			{errors && <div className="shrink-0 px-4 pt-2 space-y-2">{errors}</div>}

			<div className="flex-1 flex min-h-0 items-stretch">
				<UtilityRail />
				{board}
				{rightRail}
			</div>
		</div>
	)
}
