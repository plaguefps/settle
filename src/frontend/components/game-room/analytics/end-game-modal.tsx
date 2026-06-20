import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { AnalyticsDialog } from "@/frontend/components/game-room/analytics/analytics-dialog"
import { GameAnalyticsContent } from "@/frontend/components/game-room/analytics/game-analytics-content"
import { PlayerName } from "@/frontend/components/game-room/player-name"
import { Button } from "@/frontend/components/ui/button"
import { DialogFooter } from "@/frontend/components/ui/dialog"
import { countSeatsReady } from "@/shared/game/core/seat-ready"
import { cn } from "@/shared/lib/utils"

type EndGameModalProps = {
	publicState: GamePublicState
	userId: UserId
	analytics: GameAnalytics | null
	sendAction: (action: GameAction) => void
}

/** Transparent end-game modal with analytics and rematch controls. */
export function EndGameModal({ publicState, userId, analytics, sendAction }: EndGameModalProps) {
	const isHost = publicState.hostId === userId
	const me = publicState.players.find(p => p.userId === userId)
	const winnerId = publicState.winnerId

	const readyCount = countSeatsReady(publicState.players)
	const totalPlayers = publicState.players.length

	return (
		<AnalyticsDialog
			open
			showCloseButton={false}
			contentClassName="border-border/60 bg-card/80 backdrop-blur-md"
			overlayClassName="bg-black/30 supports-backdrop-filter:backdrop-blur-[2px]"
			headerClassName="text-center"
			titleClassName={cn(
				"text-xl font-bold",
				winnerId == null ? "text-foreground" : "text-green-600 dark:text-green-400",
			)}
			title={
				winnerId == null ? (
					"Game over"
				) : winnerId === userId ? (
					"You win!"
				) : (
					<>
						<PlayerName
							state={publicState}
							userId={winnerId}
							displayName={
								publicState.playerStates.find(p => p.userId === winnerId)?.displayName ?? "Unknown"
							}
						/>{" "}
						wins!
					</>
				)
			}
			description={
				<span className="text-center">
					Review the match stats, then rematch or return to the lobby.
				</span>
			}
			footer={
				<DialogFooter className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<p className="text-sm text-muted-foreground">
						{readyCount}/{totalPlayers} ready for rematch
					</p>
					<div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
						<Button
							type="button"
							className={cn(
								"bg-green-600 text-white hover:bg-green-600/90",
								me?.ready && "ring-2 ring-green-400/80",
							)}
							onClick={() => sendAction({ type: "toggle_ready" })}
						>
							{me?.ready ? "Rematch ✓" : "Rematch"}
						</Button>
						{isHost ? (
							<Button
								type="button"
								variant="destructive"
								onClick={() => sendAction({ type: "return_to_lobby" })}
							>
								Return to Lobby
							</Button>
						) : null}
					</div>
				</DialogFooter>
			}
		>
			{analytics ? (
				<GameAnalyticsContent
					publicState={publicState}
					viewerUserId={userId}
					analytics={analytics}
				/>
			) : null}
		</AnalyticsDialog>
	)
}
