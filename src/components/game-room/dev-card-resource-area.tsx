import type { GamePublicState } from "@/game/protocol/messages"
import { ResourceClickRow } from "@/components/game-room/resource-click-row"
import { ResourceIcon } from "@/components/game/icons"
import { Button } from "@/components/ui/button"
import { RESOURCES, emptyHand, type Resource } from "@/game/types"
import { cn } from "@/lib/utils"

type DevCardResourceAreaProps = {
	mode: "monopoly" | "year_of_plenty"
	publicState: GamePublicState
	selected: Resource[]
	onBankPick: (resource: Resource) => void
	onRemovePick: (resource: Resource) => void
	onConfirm: () => void
	onCancel: () => void
}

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
			<div className="flex flex-wrap items-center gap-2">
				{RESOURCES.map(r => {
					const bankCount = publicState.bankStock[r] ?? 0
					const picked = selected.filter(s => s === r).length
					const disabled =
						mode === "monopoly"
							? selected.length >= 1
							: bankCount <= picked || selected.length >= picksRequired
					return (
						<Button
							key={r}
							type="button"
							variant="ghost"
							size="icon"
							disabled={disabled}
							className={cn(
								"relative h-auto w-auto p-1 hover:bg-white/10 disabled:opacity-40",
								picked > 0 && "ring-2 ring-primary",
							)}
							onClick={() => onBankPick(r)}
							aria-label={`Select ${r}`}
						>
							<ResourceIcon resource={r} size={36} />
							{mode === "year_of_plenty" && (
								<span className="absolute -right-0.5 -bottom-0.5 rounded bg-black/70 px-1 text-[10px] text-white">
									{bankCount}
								</span>
							)}
						</Button>
					)
				})}
			</div>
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
