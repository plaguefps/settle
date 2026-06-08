import type { ReactNode } from "react"
import { GameLogOverlay } from "@/frontend/components/game-shell/game-log-overlay"
import { PlayerChips } from "@/frontend/components/game-shell/player-chips"

type GameShellProps = {
	errors?: ReactNode
	board: ReactNode
	bottomDock: ReactNode
	sidePanel?: ReactNode
}

/** Immersive in-game layout: full-screen board with all chrome floating above it. */
export function GameShell({ errors, board, bottomDock, sidePanel }: GameShellProps) {
	return (
		<div className="relative h-svh w-full overflow-hidden bg-game-ocean text-primary-foreground">
			<div className="absolute inset-0 z-0">{board}</div>

			{errors && <div className="absolute inset-x-0 top-2 z-30 space-y-2 px-4">{errors}</div>}

			<PlayerChips />
			<GameLogOverlay />

			{sidePanel && (
				<div className="pointer-events-none absolute bottom-24 left-3 z-30 max-w-xs [&>*]:pointer-events-auto">
					{sidePanel}
				</div>
			)}

			<div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 [&_*]:pointer-events-auto">
				<div className="px-3 py-1.5">{bottomDock}</div>
			</div>
		</div>
	)
}
