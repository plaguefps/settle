import { ResourceIcon } from "@/components/game/icons"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"

/** Standard Catan bank supply per resource type (placeholder until tracked in game state). */
export const PLACEHOLDER_BANK_STOCK: ResourceHand = {
	lumber: 19,
	brick: 19,
	wool: 19,
	grain: 19,
	ore: 19,
}

type BankResourceBarProps = {
	stock?: ResourceHand
}

export function BankResourceBar({ stock = PLACEHOLDER_BANK_STOCK }: BankResourceBarProps) {
	return (
		<div className="rounded-lg border border-white/20 bg-card px-3 py-2 shadow-sm">
			<p className="mb-2 text-xs font-medium text-muted-foreground">Bank</p>
			<div className="flex flex-wrap items-center gap-2">
				{RESOURCES.map((r: Resource) => (
					<ResourceIcon key={r} resource={r} count={stock[r] ?? 0} size={32} />
				))}
			</div>
		</div>
	)
}
