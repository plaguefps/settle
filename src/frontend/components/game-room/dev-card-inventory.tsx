import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { DevCardConfirmPopover } from "@/frontend/components/game-room/dev-card-confirm-popover"
import {
	type DevCardItem,
	type DevCardStack,
	groupDevCardsByType,
} from "@/frontend/components/game-room/dev-card-stack-order"
import { useStableDevCardStackOrder } from "@/frontend/components/game-room/use-stable-dev-card-stack-order"
import { DevCardIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"
import { DEV_CARD_INFO, devCardTooltip } from "@/shared/game/dev-cards"
import { cn } from "@/shared/lib/utils"

type DevCardInventoryProps = {
	devCards: PlayerPrivateState["devCards"]
	iconSize?: number
	canPlay?: (card: DevCardItem) => boolean
	confirmCardId?: string | null
	onCardClick?: (card: DevCardItem) => void
	onConfirmPlay?: () => void
	onCancelPlay?: () => void
}

function pickCardFromStack(
	cards: readonly DevCardItem[],
	canPlay?: (card: DevCardItem) => boolean,
): DevCardItem {
	if (canPlay) {
		const playable = cards.find(canPlay)
		if (playable) return playable
	}
	return cards[0]!
}

/** `card.playable` is server state; `canPlay` is current game-rule eligibility. */
function stackVisualState(
	stack: DevCardStack,
	activeCard: DevCardItem,
	canPlay?: (card: DevCardItem) => boolean,
) {
	const rulePlayable = canPlay?.(activeCard) ?? false
	const dimmed = stack.cards.every(card => !card.playable)
	return { rulePlayable, dimmed }
}

function stackTooltipHint(activeCard: DevCardItem, rulePlayable: boolean): string | null {
	if (!activeCard.playable) return "Purchased this turn"
	if (rulePlayable) return "Click to play"
	if (activeCard.playable) return "Cannot play right now"
	return null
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
	const typeOrder = useStableDevCardStackOrder(devCards)

	if (devCards.length === 0) return null

	const stacks = groupDevCardsByType(devCards, typeOrder)
	const buttonSize = { width: iconSize, height: iconSize, minWidth: iconSize, minHeight: iconSize }

	return (
		<div className="flex flex-wrap items-center gap-1.5">
			{stacks.map(stack => {
				const count = stack.cards.length
				const activeCard = pickCardFromStack(stack.cards, canPlay)
				const { rulePlayable, dimmed } = stackVisualState(stack, activeCard, canPlay)
				const showConfirm = stack.cards.some(card => confirmCardId === card.id)
				const tooltipHint = stackTooltipHint(activeCard, rulePlayable)

				const button = (
					<span className="relative inline-flex shrink-0" style={buttonSize}>
						<Button
							type="button"
							variant="ghost"
							className={cn(
								"inline-flex shrink-0 items-center justify-center bg-transparent p-0 hover:bg-transparent dark:hover:bg-transparent",
								dimmed && "opacity-60",
								rulePlayable &&
									"hover:-translate-y-0.5 hover:ring-2 hover:ring-primary/60 active:translate-y-0",
								showConfirm && "ring-2 ring-primary",
							)}
							style={buttonSize}
							aria-label={devCardTooltip(stack.type)}
							onClick={() => {
								if (rulePlayable && onCardClick) onCardClick(activeCard)
							}}
							disabled={!rulePlayable && !showConfirm}
						>
							<DevCardIcon type={stack.type} size={iconSize} />
						</Button>
						{count > 1 && (
							<span className="absolute -top-1 -right-1 z-10 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-bold text-primary-foreground">
								{count}
							</span>
						)}
					</span>
				)

				const wrapped =
					showConfirm && onConfirmPlay && onCancelPlay ? (
						<DevCardConfirmPopover
							cardType={stack.type}
							onConfirm={onConfirmPlay}
							onCancel={onCancelPlay}
						>
							{button}
						</DevCardConfirmPopover>
					) : (
						button
					)

				return (
					<Tooltip key={stack.type}>
						<TooltipTrigger render={<span className="inline-flex shrink-0" />}>
							{wrapped}
						</TooltipTrigger>
						<TooltipContent className="flex max-w-xs flex-col items-start gap-1.5 px-3.5 py-2.5 text-left text-sm">
							<p className="text-base font-semibold">{DEV_CARD_INFO[stack.type].name}</p>
							<p className="leading-snug text-muted-foreground">
								{DEV_CARD_INFO[stack.type].description}
							</p>
							{tooltipHint && <p className="text-xs text-muted-foreground">{tooltipHint}</p>}
						</TooltipContent>
					</Tooltip>
				)
			})}
		</div>
	)
}
