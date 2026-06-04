import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { PlayerCard } from "./player-card"

type PlayerRailProps = {
	publicState: GamePublicState
	currentPlayerId: string | null
	viewerUserId: string
}

/** UI for player rail. */
export function PlayerRail({ publicState, currentPlayerId, viewerUserId }: PlayerRailProps) {
	return (
		<div className="space-y-2">
			{publicState.playerStates.map(ps => {
				const lobby = publicState.players.find(p => p.userId === ps.userId)
				return (
					<PlayerCard
						key={ps.userId}
						displayName={ps.displayName}
						color={lobby?.color ?? ps.color}
						victoryPoints={ps.victoryPoints}
						trueVictoryPoints={ps.userId === viewerUserId ? ps.trueVictoryPoints : undefined}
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
