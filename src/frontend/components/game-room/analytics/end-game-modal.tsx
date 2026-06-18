import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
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
	const winner = publicState.playerStates.find(p => p.userId === publicState.winnerId)
	const winnerMessage =
		publicState.winnerId === userId
			? "You win!"
			: winner
				? `${winner.displayName} wins!`
				: "Game over"

	const readyCount = countSeatsReady(publicState.players)
	const totalPlayers = publicState.players.length

	return (
		<Dialog open>
			<DialogContent
				showCloseButton={false}
				className="flex max-h-[90vh] max-w-3xl flex-col gap-4 overflow-hidden border-border/60 bg-card/80 backdrop-blur-md sm:max-w-3xl"
				overlayClassName="bg-black/30 supports-backdrop-filter:backdrop-blur-[2px]"
			>
				<DialogHeader>
					<DialogTitle className="text-xl text-amber-300">{winnerMessage}</DialogTitle>
					<DialogDescription>
						Review the match stats, then rematch or return to the lobby.
					</DialogDescription>
				</DialogHeader>

				{analytics ? <GameAnalyticsContent analytics={analytics} /> : null}

				<DialogFooter className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<p className="text-sm text-muted-foreground">
						{readyCount}/{totalPlayers} ready for rematch
					</p>
					<div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
						<Button
							type="button"
							variant={me?.ready ? "default" : "secondary"}
							onClick={() => sendAction({ type: "toggle_ready" })}
						>
							{me?.ready ? "Rematch ✓" : "Rematch"}
						</Button>
						{isHost ? (
							<Button
								type="button"
								variant="outline"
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
