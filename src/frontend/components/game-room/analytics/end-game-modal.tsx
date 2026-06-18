import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { AnalyticsPlayerName } from "@/frontend/components/game-room/analytics/analytics-player-name"
import { GameAnalyticsContent } from "@/frontend/components/game-room/analytics/game-analytics-content"
import { Button } from "@/frontend/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/frontend/components/ui/dialog"
import { countSeatsReady } from "@/shared/game/core/seat-ready"
import { cn } from "@/shared/lib/utils"

type EndGameModalProps = {
	publicState: GamePublicState
	userId: string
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
		<Dialog open>
			<DialogContent
				showCloseButton={false}
				className="flex max-h-[90vh] max-w-3xl flex-col gap-4 overflow-hidden border-border/60 bg-card/80 backdrop-blur-md sm:max-w-3xl"
				overlayClassName="bg-black/30 supports-backdrop-filter:backdrop-blur-[2px]"
			>
				<DialogHeader className="text-center">
					<DialogTitle
						className={cn(
							"text-xl font-bold",
							winnerId == null ? "text-foreground" : "text-green-600 dark:text-green-400",
						)}
					>
						{winnerId == null ? (
							"Game over"
						) : winnerId === userId ? (
							"You win!"
						) : (
							<>
								<AnalyticsPlayerName
									publicState={publicState}
									userId={winnerId}
									displayName={
										publicState.playerStates.find(p => p.userId === winnerId)?.displayName ??
										"Unknown"
									}
								/>{" "}
								wins!
							</>
						)}
					</DialogTitle>
					<DialogDescription className="text-center">
						Review the match stats, then rematch or return to the lobby.
					</DialogDescription>
				</DialogHeader>

				{analytics ? (
					<GameAnalyticsContent
						publicState={publicState}
						viewerUserId={userId}
						analytics={analytics}
					/>
				) : null}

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
			</DialogContent>
		</Dialog>
	)
}
