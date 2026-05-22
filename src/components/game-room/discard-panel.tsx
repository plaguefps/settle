import type { ResourceHand } from "@/game/types"
import { Button } from "@/components/ui/button"
import { resourceCount } from "@/game/state/types"

type DiscardPanelProps = {
	required: number
	selected: ResourceHand
	onConfirm: (cards: ResourceHand) => void
}

export function DiscardPanel({ required, selected, onConfirm }: DiscardPanelProps) {
	const selectedTotal = resourceCount(selected)

	return (
		<div className="flex shrink-0 items-center justify-between gap-4 border-t border-destructive/40 bg-destructive/10 px-4 py-2">
			<p className="text-sm font-medium text-destructive">
				Discard {required} cards — click resources below; counts preview what you&apos;ll keep (
				{selectedTotal}/{required})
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
