import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { DevCardInventory } from "@/frontend/components/game-room/dev-card-inventory"
import { canPlayDevCard } from "@/frontend/hooks/use-dev-card-flow"

type PlayingDevCardRailProps = {
	devCards: PlayerPrivateState["devCards"]
	publicState: GamePublicState
	userId: UserId
	devCardFlowActive: boolean
	confirmDevCardId: string | null
	onDevCardClick: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm: () => void
	onDevCardCancel: () => void
}

/** Left-column dev card inventory during the playing phase. */
export function PlayingDevCardRail({
	devCards,
	publicState,
	userId,
	devCardFlowActive,
	confirmDevCardId,
	onDevCardClick,
	onDevCardConfirm,
	onDevCardCancel,
}: PlayingDevCardRailProps) {
	if (devCards.length === 0) return null

	return (
		<div className="absolute bottom-0 left-0 z-10 flex min-h-14 items-center pl-1">
			<DevCardInventory
				devCards={devCards}
				iconSize={50}
				canPlay={card => canPlayDevCard(publicState, userId, card, devCardFlowActive)}
				confirmCardId={confirmDevCardId}
				onCardClick={onDevCardClick}
				onConfirmPlay={onDevCardConfirm}
				onCancelPlay={onDevCardCancel}
			/>
		</div>
	)
}
