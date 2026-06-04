import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { DevCardConfirmPopover } from "@/frontend/components/game-room/dev-card-confirm-popover"
import { DevCardIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"
import { DEV_CARD_INFO, devCardTooltip } from "@/shared/game/dev-cards"
import { cn } from "@/shared/lib/utils"

type DevCardInventoryProps = {
	devCards: PlayerPrivateState["devCards"]
	iconSize?: number
	canPlay?: (card: PlayerPrivateState["devCards"][number]) => boolean
	confirmCardId?: string | null
	onCardClick?: (card: PlayerPrivateState["devCards"][number]) => void
	onConfirmPlay?: () => void
	onCancelPlay?: () => void
}

/** UI for dev card inventory. */
export function DevCardInventory({
	devCards,
	iconSize = 40,
	canPlay,
	confirmCardId = null,
	onCardClick,
	onConfirmPlay,
	onCancelPlay,
}: DevCardInventoryProps) {
	if (devCards.length === 0) return null

	return (
		<div className="flex flex-wrap items-center gap-1.5">
			{devCards.map(card => {
				const playable = canPlay?.(card) ?? false
				const showConfirm = confirmCardId === card.id

				const button = (
					<Button
						type="button"
						variant="ghost"
						className={cn(
							"inline-flex shrink-0 items-center justify-center p-1",
							!card.playable && "opacity-60",
							playable && "hover:ring-2 hover:ring-primary/60",
							showConfirm && "ring-2 ring-primary",
						)}
						style={{ width: iconSize, height: iconSize, minWidth: iconSize, minHeight: iconSize }}
						aria-label={devCardTooltip(card.type)}
						onClick={() => {
							if (playable && onCardClick) onCardClick(card)
						}}
						disabled={!playable && !showConfirm}
					>
						<DevCardIcon size={iconSize} />
					</Button>
				)

				const wrapped =
					showConfirm && onConfirmPlay && onCancelPlay ? (
						<DevCardConfirmPopover
							cardType={card.type}
							onConfirm={onConfirmPlay}
							onCancel={onCancelPlay}
						>
							{button}
						</DevCardConfirmPopover>
					) : (
						button
					)

				return (
					<Tooltip key={card.id}>
						<TooltipTrigger render={<span className="inline-flex shrink-0" />}>
							{wrapped}
						</TooltipTrigger>
						<TooltipContent className="max-w-xs text-left">
							<p className="font-medium">{DEV_CARD_INFO[card.type].name}</p>
							<p className="text-muted-foreground">{DEV_CARD_INFO[card.type].description}</p>
							{!card.playable && (
								<p className="mt-1 text-xs text-muted-foreground">Purchased this turn</p>
							)}
							{card.playable && playable && (
								<p className="mt-1 text-xs text-muted-foreground">Click to play</p>
							)}
							{card.playable && !playable && (
								<p className="mt-1 text-xs text-muted-foreground">Cannot play right now</p>
							)}
						</TooltipContent>
					</Tooltip>
				)
			})}
		</div>
	)
}
