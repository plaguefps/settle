import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Resource, ResourceHand } from "@/shared/game/types"
import { DiscardResourceArea } from "@/frontend/components/game-room/discard-resource-area"
import { cn } from "@/shared/lib/utils"

type DockContextPanelProps = {
	hand: ResourceHand
	devCards?: PlayerPrivateState["devCards"]
	tradeArea?: React.ReactNode
	discardPile?: ResourceHand
	onMoveToDiscard?: (resource: Resource) => void
	onMoveToHand?: (resource: Resource) => void
	canAddToDiscard?: boolean
	devCardArea?: React.ReactNode
}

/** Expanded panel for trade, discard, or dev-card resource picking. */
export function DockContextPanel({
	hand,
	devCards = [],
	tradeArea,
	discardPile,
	onMoveToDiscard,
	onMoveToHand,
	canAddToDiscard = true,
	devCardArea,
}: DockContextPanelProps) {
	const inDiscardMode = Boolean(discardPile && onMoveToDiscard && onMoveToHand)
	const inTradeMode = Boolean(tradeArea)
	const inDevCardMode = Boolean(devCardArea)

	if (!inDiscardMode && !inTradeMode && !inDevCardMode) return null

	return (
		<div
			className={cn(
				"game-chrome-surface flex w-full rounded-xl px-2 py-2",
				inTradeMode || inDevCardMode ? "min-h-36 flex-col items-stretch" : "min-h-14 items-center",
				inDiscardMode && !inTradeMode && !inDevCardMode && "min-h-28 items-center",
			)}
		>
			{inDevCardMode && devCardArea ? (
				devCardArea
			) : inTradeMode && tradeArea ? (
				tradeArea
			) : inDiscardMode && discardPile && onMoveToDiscard && onMoveToHand ? (
				<DiscardResourceArea
					hand={hand}
					discardPile={discardPile}
					devCards={devCards}
					onMoveToDiscard={onMoveToDiscard}
					onMoveToHand={onMoveToHand}
					canAddMore={canAddToDiscard}
				/>
			) : null}
		</div>
	)
}
