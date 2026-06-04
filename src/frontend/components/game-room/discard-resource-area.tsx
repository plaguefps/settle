import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { DevCardInventory } from "@/frontend/components/game-room/dev-card-inventory"
import { ResourceIcon } from "@/frontend/components/game/icons"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { cn } from "@/shared/lib/utils"

type DiscardResourceAreaProps = {
	hand: ResourceHand
	discardPile: ResourceHand
	devCards?: PlayerPrivateState["devCards"]
	onMoveToDiscard: (resource: Resource) => void
	onMoveToHand: (resource: Resource) => void
	canAddMore: boolean
}

function ResourceClickRow({
	counts,
	onResourceClick,
	emptyMessage,
	variant,
	addDisabled,
}: {
	counts: ResourceHand
	onResourceClick: (resource: Resource) => void
	emptyMessage: string
	variant: "hand" | "discard"
	addDisabled?: boolean
}) {
	const visible = RESOURCES.filter(r => (counts[r] ?? 0) > 0)

	if (visible.length === 0) {
		return <span className="text-sm text-muted-foreground">{emptyMessage}</span>
	}

	return (
		<>
			{visible.map(r => (
				<button
					key={r}
					type="button"
					disabled={variant === "hand" && addDisabled}
					className={cn(
						"rounded-lg p-1 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50",
						variant === "discard" && "hover:bg-destructive/20",
					)}
					onClick={() => onResourceClick(r)}
					aria-label={
						variant === "hand" ? `Move one ${r} to discard pile` : `Return one ${r} to hand`
					}
				>
					<ResourceIcon resource={r} count={counts[r] ?? 0} size={40} />
				</button>
			))}
		</>
	)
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
