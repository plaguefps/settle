import { GamePanel } from "@/components/game/game-panel"
import { ResourceIcon } from "@/components/game/icons"
import { INITIAL_BANK_STOCK_PER_RESOURCE } from "@/game/rules/trade"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"

/** Default bank supply per resource when state is unavailable. */
export const PLACEHOLDER_BANK_STOCK: ResourceHand = Object.fromEntries(
	RESOURCES.map(r => [r, INITIAL_BANK_STOCK_PER_RESOURCE]),
) as ResourceHand

type BankResourceBarProps = {
	stock?: ResourceHand
}

export function BankResourceBar({ stock = PLACEHOLDER_BANK_STOCK }: BankResourceBarProps) {
	return (
		<GamePanel variant="compact" className="px-3 py-2">
			<p className="mb-2 font-game-display text-xs font-medium tracking-wide text-primary-foreground/70 uppercase">
				Bank
			</p>
			<div className="flex flex-wrap items-center gap-2">
				{RESOURCES.map((r: Resource) => (
					<ResourceIcon key={r} resource={r} count={stock[r] ?? 0} size={32} />
				))}
			</div>
		</GamePanel>
	)
}
