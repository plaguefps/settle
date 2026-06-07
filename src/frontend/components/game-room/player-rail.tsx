import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { PlayerCard } from "./player-card"

/** UI for player rail. */
export function PlayerRail() {
	const { publicState, privateState, viewerUserId } = useRoomViewerState()
	if (!publicState) return null

	const currentPlayerId = publicState.currentPlayerId

	return (
		<div className="space-y-2">
			{publicState.playerStates.map(ps => {
				const lobby = publicState.players.find(p => p.userId === ps.userId)
				const showTrueVp =
					ps.userId === viewerUserId &&
					privateState != null &&
					privateState.totalVictoryPoints > ps.victoryPoints
				return (
					<PlayerCard
						key={ps.userId}
						displayName={ps.displayName}
						color={lobby?.color ?? ps.color}
						victoryPoints={ps.victoryPoints}
						trueVictoryPoints={showTrueVp ? privateState.totalVictoryPoints : undefined}
						resourceCount={ps.resourceCount}
						devCardCount={ps.devCardCount}
						longestRoad={ps.longestRoad}
						knightsPlayed={ps.knightsPlayed}
						hasLongestRoad={publicState.longestRoadPlayerId === ps.userId}
						hasLargestArmy={publicState.largestArmyPlayerId === ps.userId}
						isActive={currentPlayerId === ps.userId}
						disconnected={publicState.disconnectedUserIds.includes(ps.userId)}
					/>
				)
			})}
		</div>
	)
}
