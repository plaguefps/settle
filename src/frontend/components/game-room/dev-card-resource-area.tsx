import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { BankResourcePicker } from "@/frontend/components/game-room/bank-resource-picker"
import { ResourceClickRow } from "@/frontend/components/game-room/resource-click-row"
import { Button } from "@/frontend/components/ui/button"
import { RESOURCES, emptyHand, type Resource } from "@/shared/game/types"

type DevCardResourceAreaProps = {
	mode: "monopoly" | "year_of_plenty"
	publicState: GamePublicState
	selected: Resource[]
	onBankPick: (resource: Resource) => void
	onRemovePick: (resource: Resource) => void
	onConfirm: () => void
	onCancel: () => void
}

/** UI for dev card resource area. */
export function DevCardResourceArea({
	mode,
	publicState,
	selected,
	onBankPick,
	onRemovePick,
	onConfirm,
	onCancel,
}: DevCardResourceAreaProps) {
	const picksRequired = mode === "monopoly" ? 1 : 2
	const selectedCounts = selected.reduce(
		(acc, r) => {
			acc[r] = (acc[r] ?? 0) + 1
			return acc
		},
		{ ...emptyHand() },
	)
	const canConfirm =
		mode === "monopoly"
			? selected.length === 1
			: selected.length === 2 &&
				RESOURCES.every(r => (selectedCounts[r] ?? 0) <= (publicState.bankStock[r] ?? 0))

	const title =
		mode === "monopoly" ? "Monopoly — choose a resource" : "Year of Plenty — pick two from the bank"

	return (
		<div className="flex min-w-0 flex-1 flex-col gap-2">
			<p className="text-xs font-medium text-muted-foreground">{title}</p>
			<BankResourcePicker
				bankStock={publicState.bankStock}
				selectedCounts={selectedCounts}
				showBankCounts={mode === "year_of_plenty"}
				useGhostButtons
				onPick={onBankPick}
				disabled={resource => {
					const bankCount = publicState.bankStock[resource] ?? 0
					const picked = selected.filter(s => s === resource).length
					return mode === "monopoly"
						? selected.length >= 1
						: bankCount <= picked || selected.length >= picksRequired
				}}
			/>
			{selected.length > 0 && (
				<div className="flex flex-wrap gap-1">
					<ResourceClickRow
						counts={selectedCounts}
						variant="selected"
						onResourceClick={onRemovePick}
					/>
				</div>
			)}
			<div className="flex gap-2">
				<Button type="button" className="flex-1" disabled={!canConfirm} onClick={onConfirm}>
					Confirm
				</Button>
				<Button type="button" variant="outline" className="flex-1" onClick={onCancel}>
					Cancel
				</Button>
			</div>
		</div>
	)
}
