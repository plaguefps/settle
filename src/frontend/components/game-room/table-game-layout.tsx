import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { BoardArea } from "@/frontend/components/game-room/board-area"
import { usePanelAnchorRefs } from "@/frontend/components/game-room/panel-anchor-context"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { TablePlayerPanel } from "@/frontend/components/game-room/table-player-panel"
import { cn } from "@/shared/lib/utils"

type TableGameLayoutProps = {
	roomName: string
	connected: boolean
	phase: string
	publicState: GamePublicState | null
	board: ReactNode
	footer?: ReactNode
	rightRail: ReactNode
	errors?: ReactNode
}

/** Tabletop game layout: board center, player panels around the felt, compact rails. */
export function TableGameLayout({
	roomName,
	connected,
	phase,
	publicState,
	board,
	footer,
	rightRail,
	errors,
}: TableGameLayoutProps) {
	const { privateState, viewerUserId } = useRoomViewerState()
	const panelRefs = usePanelAnchorRefs()!

	const players = publicState?.playerStates ?? []
	const currentPlayerId = publicState?.currentPlayerId

	const leftPlayers = players.filter((_, i) => i % 2 === 0)
	const rightPlayers = players.filter((_, i) => i % 2 === 1)

	return (
		<div className="flex h-screen flex-col overflow-hidden bg-game-table text-[oklch(0.92_0.02_75)]">
			<header className="flex shrink-0 items-center justify-between border-b border-[oklch(0.35_0.05_55/0.35)] bg-game-table-rail px-4 py-2 shadow-sm">
				<div className="flex min-w-0 items-center gap-3">
					<Link to="/" className="shrink-0 text-sm text-[oklch(0.85_0.03_75)] hover:text-white">
						← Lobby
					</Link>
					<h1 className="truncate font-heading text-lg font-bold tracking-tight">{roomName}</h1>
					<span
						className={cn(
							"shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
							connected ? "bg-[oklch(0.55_0.14_145)]" : "bg-[oklch(0.55_0.18_25)]",
						)}
					>
						{connected ? "Connected" : "Reconnecting…"}
					</span>
				</div>
				<span className="shrink-0 text-sm text-[oklch(0.78_0.03_75)] capitalize">{phase}</span>
			</header>

			{errors && <div className="shrink-0 space-y-2 px-4 pt-2">{errors}</div>}

			<div className="flex min-h-0 flex-1">
				{players.length > 0 && (
					<aside className="hidden w-44 shrink-0 flex-col justify-center gap-2 overflow-y-auto p-2 lg:flex xl:w-48">
						{leftPlayers.map(ps => {
							const lobby = publicState?.players.find(p => p.userId === ps.userId)
							const showTrueVp =
								ps.userId === viewerUserId &&
								privateState != null &&
								privateState.totalVictoryPoints > ps.victoryPoints
							return (
								<TablePlayerPanel
									key={ps.userId}
									ref={el => {
										panelRefs.current.set(ps.userId, el)
									}}
									displayName={ps.displayName}
									color={lobby?.color ?? ps.color}
									victoryPoints={ps.victoryPoints}
									trueVictoryPoints={showTrueVp ? privateState.totalVictoryPoints : undefined}
									resourceCount={ps.resourceCount}
									devCardCount={ps.devCardCount}
									longestRoad={ps.longestRoad}
									knightsPlayed={ps.knightsPlayed}
									hasLongestRoad={publicState?.longestRoadPlayerId === ps.userId}
									hasLargestArmy={publicState?.largestArmyPlayerId === ps.userId}
									isActive={currentPlayerId === ps.userId}
									disconnected={publicState?.disconnectedUserIds.includes(ps.userId)}
								/>
							)
						})}
					</aside>
				)}

				<main className="flex min-h-0 min-w-0 flex-1 flex-col">
					<BoardArea footer={footer}>{board}</BoardArea>
				</main>

				<div className="flex min-h-0 w-56 shrink-0 flex-col lg:w-64 xl:w-72">
					{players.length > 0 && (
						<div className="flex gap-2 overflow-x-auto p-2 lg:hidden">
							{players.map(ps => {
								const lobby = publicState?.players.find(p => p.userId === ps.userId)
								return (
									<div key={ps.userId} className="w-36 shrink-0">
										<TablePlayerPanel
											ref={el => {
												panelRefs.current.set(ps.userId, el)
											}}
											compact
											displayName={ps.displayName}
											color={lobby?.color ?? ps.color}
											victoryPoints={ps.victoryPoints}
											resourceCount={ps.resourceCount}
											devCardCount={ps.devCardCount}
											longestRoad={ps.longestRoad}
											knightsPlayed={ps.knightsPlayed}
											hasLongestRoad={publicState?.longestRoadPlayerId === ps.userId}
											hasLargestArmy={publicState?.largestArmyPlayerId === ps.userId}
											isActive={currentPlayerId === ps.userId}
										/>
									</div>
								)
							})}
						</div>
					)}

					{players.length > 0 && (
						<aside className="hidden flex-col justify-center gap-2 overflow-y-auto p-2 lg:flex">
							{rightPlayers.map(ps => {
								const lobby = publicState?.players.find(p => p.userId === ps.userId)
								const showTrueVp =
									ps.userId === viewerUserId &&
									privateState != null &&
									privateState.totalVictoryPoints > ps.victoryPoints
								return (
									<TablePlayerPanel
										key={ps.userId}
										ref={el => {
											panelRefs.current.set(ps.userId, el)
										}}
										displayName={ps.displayName}
										color={lobby?.color ?? ps.color}
										victoryPoints={ps.victoryPoints}
										trueVictoryPoints={showTrueVp ? privateState.totalVictoryPoints : undefined}
										resourceCount={ps.resourceCount}
										devCardCount={ps.devCardCount}
										longestRoad={ps.longestRoad}
										knightsPlayed={ps.knightsPlayed}
										hasLongestRoad={publicState?.longestRoadPlayerId === ps.userId}
										hasLargestArmy={publicState?.largestArmyPlayerId === ps.userId}
										isActive={currentPlayerId === ps.userId}
										disconnected={publicState?.disconnectedUserIds.includes(ps.userId)}
									/>
								)
							})}
						</aside>
					)}

					<div className="min-h-0 flex-1 overflow-hidden">{rightRail}</div>
				</div>
			</div>
		</div>
	)
}
