import type { UserId } from "@/shared/types/ids"
import { useRef } from "react"
import { PlayerCard } from "@/frontend/components/game-room/player-card"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { useAnimationAnchor, useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"

type AnchoredPlayerCardProps = {
	userId: UserId
	displayName: string
	color: string
	image?: string | null
	victoryPoints: number
	trueVictoryPoints?: number
	resourceCount: number
	devCardCount: number
	longestRoad: number
	knightsPlayed: number
	hasLongestRoad: boolean
	hasLargestArmy: boolean
	isActive: boolean
	disconnected: boolean
}

function AnchoredPlayerCard({ userId, ...props }: AnchoredPlayerCardProps) {
	const ref = useRef<HTMLDivElement>(null)
	const { playerAnchorId } = useAnchorRegistry()
	useAnimationAnchor(playerAnchorId(userId), ref)

	return (
		<div ref={ref}>
			<PlayerCard {...props} variant="overlay" anchorUserId={userId} />
		</div>
	)
}

/** Floating player cards for animation anchors and turn awareness. */
export function PlayerChips() {
	const { publicState, privateState, viewerUserId } = useRoomViewerState()
	if (!publicState) return null

	const currentPlayerId = publicState.currentPlayerId

	return (
		<div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex flex-wrap justify-center gap-2 px-2">
			{publicState.playerStates.map(ps => {
				const lobby = publicState.players.find(p => p.userId === ps.userId)
				const showTrueVp =
					ps.userId === viewerUserId &&
					privateState != null &&
					privateState.totalVictoryPoints > ps.victoryPoints
				return (
					<AnchoredPlayerCard
						key={ps.userId}
						userId={ps.userId}
						displayName={ps.displayName}
						color={lobby?.color ?? ps.color}
						image={lobby?.image}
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
