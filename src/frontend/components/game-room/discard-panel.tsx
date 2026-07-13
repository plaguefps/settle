import type { ResourceHand } from "@/shared/game/types"
import { Button } from "@/frontend/components/ui/button"
import { resourceCount } from "@/shared/game/core/state-types"

type DiscardPanelProps = {
	required: number
	selected: ResourceHand
	onConfirm: (cards: ResourceHand) => void
}

/** UI for discard panel. */
export function DiscardPanel({ required, selected, onConfirm }: DiscardPanelProps) {
	const selectedTotal = resourceCount(selected)

	return (
		<div className="game-chrome-surface flex shrink-0 items-center justify-between gap-4 rounded-xl px-3 py-2">
			<p className="text-sm font-medium text-destructive">
				Discard {required} cards — move cards from your hand into the pile below ({selectedTotal}/
				{required})
			</p>
			<Button
				type="button"
				variant="destructive"
				size="sm"
				onClick={() => onConfirm(selected)}
				disabled={selectedTotal !== required}
			>
				Confirm discard
			</Button>
		</div>
	)
}
