import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { DevCardInventory } from "@/frontend/components/game-room/dev-card-inventory"
import { ResourceClickRow } from "@/frontend/components/game-room/resource-click-row"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"

type DiscardResourceAreaProps = {
	hand: ResourceHand
	discardPile: ResourceHand
	devCards?: PlayerPrivateState["devCards"]
	onMoveToDiscard: (resource: Resource) => void
	onMoveToHand: (resource: Resource) => void
	canAddMore: boolean
}

/** UI for discard resource area. */
export function DiscardResourceArea({
	hand,
	discardPile,
	devCards = [],
	onMoveToDiscard,
	onMoveToHand,
	canAddMore,
}: DiscardResourceAreaProps) {
	const handDisplay = Object.fromEntries(
		RESOURCES.map(r => [r, (hand[r] ?? 0) - (discardPile[r] ?? 0)]),
	) as ResourceHand

	return (
		<div className="flex min-w-0 flex-1 flex-col gap-2">
			<div className="flex min-h-12 flex-wrap items-center gap-3 rounded-md border border-dashed border-destructive/50 bg-destructive/10 px-2 py-2">
				<ResourceClickRow
					counts={discardPile}
					onResourceClick={onMoveToHand}
					emptyMessage="Click cards in your hand to add them here"
					variant="discard"
				/>
			</div>
			<div className="flex min-h-12 flex-wrap items-center gap-3">
				<ResourceClickRow
					counts={handDisplay}
					onResourceClick={onMoveToDiscard}
					emptyMessage="No cards in hand"
					variant="hand"
					addDisabled={!canAddMore}
				/>
				<DevCardInventory devCards={devCards} />
			</div>
		</div>
	)
}
