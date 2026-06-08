import { useRef } from "react"
import { ResourceIcon } from "@/frontend/components/game/icons"
import { useAnimationAnchor, useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"
import { INITIAL_BANK_STOCK_PER_RESOURCE } from "@/shared/game/trading/trade"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"

/** Default bank supply per resource when state is unavailable. */
export const PLACEHOLDER_BANK_STOCK: ResourceHand = Object.fromEntries(
	RESOURCES.map(r => [r, INITIAL_BANK_STOCK_PER_RESOURCE]),
) as ResourceHand

type BankResourceBarProps = {
	stock?: ResourceHand
}

/** UI for bank resource bar. */
export function BankResourceBar({ stock = PLACEHOLDER_BANK_STOCK }: BankResourceBarProps) {
	const ref = useRef<HTMLDivElement>(null)
	const { bankAnchorId } = useAnchorRegistry()
	useAnimationAnchor(bankAnchorId(), ref)

	return (
		<div ref={ref} className="rounded-lg border border-white/20 bg-card px-3 py-2 shadow-sm">
			<p className="mb-2 text-xs font-medium text-muted-foreground">Bank</p>
			<div className="flex flex-wrap items-center gap-2">
				{RESOURCES.map((r: Resource) => (
					<ResourceIcon key={r} resource={r} count={stock[r] ?? 0} size={32} />
				))}
			</div>
		</div>
	)
}
