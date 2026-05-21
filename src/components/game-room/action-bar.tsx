import {
	CityIcon,
	DevCardIcon,
	DiceIcon,
	RoadIcon,
	SettlementIcon,
	TradeIcon,
} from "@/components/game/icons"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Hourglass } from "lucide-react"
import { DiceDisplay } from "./dice-display"
import { ResourceBar } from "./resource-bar"
import type { GamePublicState } from "@/game/protocol/messages"
import type { ResourceHand } from "@/game/types"

type BuildMode = "road" | "settlement" | "city"

type ActionBarProps = {
	publicState: GamePublicState
	hand: ResourceHand
	devCardCount?: number
	canBuild: boolean
	hasRolled: boolean
	canRoll: boolean
	canEndTurn: boolean
	buildMode: BuildMode | null
	onBuildModeChange: (mode: BuildMode | null) => void
	stock: { roads: number; settlements: number; cities: number }
	canAffordRoad: boolean
	canAffordSettlement: boolean
	canAffordCity: boolean
	hasRoadPieces: boolean
	hasSettlementPieces: boolean
	hasCityPieces: boolean
	canBuyDevCard: boolean
	devCardsInBank: number
	onRollDice: () => void
	onBuyDevCard: () => void
	onEndTurn: () => void
	onTradeClick: () => void
}

function ActionButton({
	label,
	onClick,
	disabled,
	active,
	children,
	count,
}: {
	label: string
	onClick: () => void
	disabled?: boolean
	active?: boolean
	children: React.ReactNode
	count?: number
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button
					type="button"
					size="icon"
					variant={active ? "default" : "secondary"}
					className="size-12 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground relative"
					onClick={onClick}
					disabled={disabled}
				>
					{children}
					{count !== undefined && (
						<span className="absolute -top-1 -right-1 text-[10px] font-bold bg-white text-primary rounded px-1 min-w-[14px]">
							{count}
						</span>
					)}
				</Button>
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	)
}

export function ActionBar(props: ActionBarProps) {
	const {
		publicState,
		hand,
		devCardCount = 0,
		canBuild,
		hasRolled,
		canRoll,
		canEndTurn,
		buildMode,
		onBuildModeChange,
		stock,
		canAffordRoad,
		canAffordSettlement,
		canAffordCity,
		hasRoadPieces,
		hasSettlementPieces,
		hasCityPieces,
		canBuyDevCard,
		devCardsInBank,
		onRollDice,
		onBuyDevCard,
		onEndTurn,
		onTradeClick,
	} = props

	function toggleBuild(mode: BuildMode) {
		onBuildModeChange(buildMode === mode ? null : mode)
	}

	const turnActionLabel = canRoll ? "Roll dice" : "End turn"
	const turnActionHandler = canRoll ? onRollDice : onEndTurn
	const turnActionEnabled = canRoll || canEndTurn

	return (
		<div className="shrink-0 flex items-end gap-3 px-4 py-3 border-t border-white/10">
			<div className="flex-1 flex items-center min-w-0 min-h-[3.5rem] bg-card rounded-lg shadow-sm border border-white/20 px-3 py-2">
				<ResourceBar hand={hand} devCardCount={devCardCount} hideZero />
			</div>

			<div className="flex flex-col items-end gap-2 shrink-0">
				<DiceDisplay lastDice={publicState.lastDice} bobbing={canRoll} />

				<div className="flex items-center gap-2">
					<ActionButton label="Trade (coming soon)" onClick={onTradeClick} disabled>
						<TradeIcon size={22} />
					</ActionButton>
					<ActionButton
						label={`Buy dev card (${devCardsInBank} left)`}
						onClick={onBuyDevCard}
						disabled={!canBuyDevCard}
					>
						<DevCardIcon size={22} />
					</ActionButton>
					<ActionButton
						label="Build road"
						onClick={() => toggleBuild("road")}
						disabled={!canBuild || !hasRolled || !canAffordRoad || !hasRoadPieces}
						active={buildMode === "road"}
						count={stock.roads}
					>
						<RoadIcon size={22} color="currentColor" />
					</ActionButton>
					<ActionButton
						label="Build settlement"
						onClick={() => toggleBuild("settlement")}
						disabled={!canBuild || !hasRolled || !canAffordSettlement || !hasSettlementPieces}
						active={buildMode === "settlement"}
						count={stock.settlements}
					>
						<SettlementIcon size={22} color="currentColor" />
					</ActionButton>
					<ActionButton
						label="Build city"
						onClick={() => toggleBuild("city")}
						disabled={!canBuild || !hasRolled || !canAffordCity || !hasCityPieces}
						active={buildMode === "city"}
						count={stock.cities}
					>
						<CityIcon size={22} color="currentColor" />
					</ActionButton>
					<ActionButton
						label={turnActionLabel}
						onClick={turnActionHandler}
						disabled={!turnActionEnabled}
					>
						{canRoll ? (
							<DiceIcon size={22} className="text-primary-foreground" />
						) : (
							<Hourglass className="size-5" />
						)}
					</ActionButton>
				</div>
			</div>
		</div>
	)
}
