import type { PlayerPrivateState } from "@/game/protocol/messages"
import { DevCardIcon } from "@/components/game/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { devCardTooltip } from "@/game/dev-cards"
import { cn } from "@/lib/utils"

type DevCardInventoryProps = {
	devCards: PlayerPrivateState["devCards"]
	iconSize?: number
}

export function DevCardInventory({ devCards, iconSize = 36 }: DevCardInventoryProps) {
	if (devCards.length === 0) return null

	return (
		<div className="flex flex-wrap items-center gap-1.5">
			{devCards.map(card => (
				<Tooltip key={card.id}>
					<TooltipTrigger asChild>
						<button
							type="button"
							className={cn("rounded p-0.5 transition-opacity", !card.playable && "opacity-60")}
							aria-label={devCardTooltip(card.type)}
						>
							<DevCardIcon size={iconSize} />
						</button>
					</TooltipTrigger>
					<TooltipContent className="max-w-xs text-left">
						{devCardTooltip(card.type)}
					</TooltipContent>
				</Tooltip>
			))}
		</div>
	)
}
