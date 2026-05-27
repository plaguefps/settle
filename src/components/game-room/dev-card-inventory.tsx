import type { PlayerPrivateState } from "@/game/protocol/messages"
import { DevCardConfirmPopover } from "@/components/game-room/dev-card-confirm-popover"
import { DevCardTypeIcon } from "@/components/game/icons/dev-card-icons"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { DEV_CARD_INFO, devCardTooltip } from "@/game/dev-cards"
import { cn } from "@/lib/utils"

type DevCardInventoryProps = {
	devCards: PlayerPrivateState["devCards"]
	iconSize?: number
	canPlay?: (card: PlayerPrivateState["devCards"][number]) => boolean
	confirmCardId?: string | null
	onCardClick?: (card: PlayerPrivateState["devCards"][number]) => void
	onConfirmPlay?: () => void
	onCancelPlay?: () => void
}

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

				const cardHeight = Math.round(iconSize * 1.15)
				const button = (
					<Button
						type="button"
						variant="ghost"
						className={cn(
							"inline-flex h-auto shrink-0 items-center justify-center rounded-md border border-game-gold-muted/25 bg-game-panel/50 p-0.5",
							!card.playable && "opacity-60",
							playable && "hover:ring-2 hover:ring-game-gold-muted",
							showConfirm && "ring-2 ring-game-gold",
						)}
						style={{
							width: Math.round(cardHeight * 0.75),
							minWidth: Math.round(cardHeight * 0.75),
							height: cardHeight,
							minHeight: cardHeight,
						}}
						aria-label={devCardTooltip(card.type)}
						onClick={() => {
							if (playable && onCardClick) onCardClick(card)
						}}
						disabled={!playable && !showConfirm}
					>
						<DevCardTypeIcon type={card.type} size={cardHeight} />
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
						<TooltipTrigger asChild>
							<span className="inline-flex shrink-0">{wrapped}</span>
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
