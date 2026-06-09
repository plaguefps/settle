import { SkipForward } from "lucide-react"
import { TradeIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"
import { cn } from "@/shared/lib/utils"

type PersistentTurnActionsProps = {
	tradeActive: boolean
	canTrade: boolean
	canEndTurn: boolean
	devCardFlowActive: boolean
	onTradeClick: () => void
	onEndTurn: () => void
}

function CoupledActionButton({
	label,
	onClick,
	disabled,
	active,
	children,
	className,
}: {
	label: string
	onClick: () => void
	disabled?: boolean
	active?: boolean
	children: React.ReactNode
	className?: string
}) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						type="button"
						size="icon"
						variant={active ? "default" : "secondary"}
						className={cn(
							"relative size-10 rounded-none bg-primary text-primary-foreground hover:bg-primary/90",
							className,
						)}
						onClick={onClick}
						disabled={disabled}
					/>
				}
			>
				{children}
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	)
}

/** Always-visible trade and end-turn controls, grouped as a persistent pair. */
export function PersistentTurnActions({
	tradeActive,
	canTrade,
	canEndTurn,
	devCardFlowActive,
	onTradeClick,
	onEndTurn,
}: PersistentTurnActionsProps) {
	return (
		<div className="flex shrink-0 overflow-hidden rounded-lg">
			<CoupledActionButton
				label={tradeActive ? "Close trade" : "Trade"}
				onClick={onTradeClick}
				disabled={devCardFlowActive || (!canTrade && !tradeActive)}
				active={tradeActive}
			>
				<TradeIcon size={20} />
			</CoupledActionButton>
			<CoupledActionButton
				label="End turn"
				onClick={onEndTurn}
				disabled={!canEndTurn || devCardFlowActive}
				className="border-l border-white/20"
			>
				<SkipForward className="size-4" />
			</CoupledActionButton>
		</div>
	)
}
