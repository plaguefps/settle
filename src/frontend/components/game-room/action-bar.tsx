import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Piece, Resource, ResourceHand } from "@/shared/game/types"
import { SkipForward } from "lucide-react"
import {
	CityIcon,
	DevCardIcon,
	RoadIcon,
	SettlementIcon,
	TradeIcon,
} from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"
import { cn } from "@/shared/lib/utils"
import { DiceDisplay } from "./dice-display"
import { DiscardResourceArea } from "./discard-resource-area"
import { ResourceBar } from "./resource-bar"
import { TurnTimerDisplay } from "./turn-timer-display"

type ActionBarProps = {
	publicState: GamePublicState
	hand: ResourceHand
	devCards?: PlayerPrivateState["devCards"]
	canBuild: boolean
	hasRolled: boolean
	canRoll: boolean
	canEndTurn: boolean
	isMyTurn: boolean
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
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
	tradeActive?: boolean
	canTrade?: boolean
	tradeArea?: React.ReactNode
	discardPile?: ResourceHand
	onMoveToDiscard?: (resource: Resource) => void
	onMoveToHand?: (resource: Resource) => void
	canAddToDiscard?: boolean
	devCardFlowActive?: boolean
	canPlayDevCard?: (card: PlayerPrivateState["devCards"][number]) => boolean
	confirmDevCardId?: string | null
	onDevCardClick?: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm?: () => void
	onDevCardCancel?: () => void
	devCardArea?: React.ReactNode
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
			<TooltipTrigger
				render={
					<Button
						type="button"
						size="icon"
						variant={active ? "default" : "secondary"}
						className="relative size-12 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
						onClick={onClick}
						disabled={disabled}
					/>
				}
			>
				{children}
				{count !== undefined && (
					<span className="absolute -top-1 -right-1 min-w-3.5 rounded bg-white px-1 text-[10px] font-bold text-primary">
						{count}
					</span>
				)}
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	)
}

/** UI for action bar. */
export function ActionBar({
	publicState,
	hand,
	devCards = [],
	canBuild,
	hasRolled,
	canRoll,
	canEndTurn,
	isMyTurn,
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
	tradeActive = false,
	canTrade = false,
	tradeArea,
	discardPile,
	onMoveToDiscard,
	onMoveToHand,
	canAddToDiscard = true,
	devCardFlowActive = false,
	canPlayDevCard,
	confirmDevCardId,
	onDevCardClick,
	onDevCardConfirm,
	onDevCardCancel,
	devCardArea,
}: ActionBarProps) {
	const inDiscardMode = Boolean(discardPile && onMoveToDiscard && onMoveToHand)
	const inTradeMode = Boolean(tradeArea)
	const inDevCardMode = Boolean(devCardArea)

	function toggleBuild(mode: Piece) {
		onBuildModeChange(buildMode === mode ? null : mode)
	}

	const turnActionLabel = "End turn"
	const turnActionHandler = onEndTurn
	const turnActionEnabled = canEndTurn

	return (
		<div className="flex shrink-0 items-end gap-3 border-t border-white/10 px-4 py-3">
			<div
				className={cn(
					"flex min-w-0 flex-1 rounded-lg border border-white/20 bg-card px-3 py-2 shadow-sm",
					inTradeMode || inDevCardMode
						? "min-h-44 flex-col items-stretch"
						: "min-h-14 items-center",
					inDiscardMode && !inTradeMode && !inDevCardMode && "min-h-30 items-center",
				)}
			>
				{inDevCardMode && devCardArea ? (
					devCardArea
				) : inTradeMode && tradeArea ? (
					tradeArea
				) : inDiscardMode && discardPile && onMoveToDiscard && onMoveToHand ? (
					<DiscardResourceArea
						hand={hand}
						discardPile={discardPile}
						devCards={devCards}
						onMoveToDiscard={onMoveToDiscard}
						onMoveToHand={onMoveToHand}
						canAddMore={canAddToDiscard}
					/>
				) : (
					<ResourceBar
						hand={hand}
						devCards={devCards}
						hideZero
						canPlayDevCard={canPlayDevCard}
						confirmDevCardId={confirmDevCardId}
						onDevCardClick={onDevCardClick}
						onDevCardConfirm={onDevCardConfirm}
						onDevCardCancel={onDevCardCancel}
					/>
				)}
			</div>

			<div className="flex shrink-0 flex-col items-end gap-2">
				<div className="flex items-center gap-2">
					<TurnTimerDisplay turnDeadlineMs={publicState.turnDeadlineMs} isMyTurn={isMyTurn} />
					<DiceDisplay
						lastDice={publicState.lastDice}
						bobbing={canRoll}
						canRoll={canRoll}
						onRollDice={onRollDice}
					/>
				</div>

				<div className="flex items-center gap-2">
					<ActionButton
						label={tradeActive ? "Close trade" : "Trade"}
						onClick={onTradeClick}
						disabled={devCardFlowActive || (!canTrade && !tradeActive)}
						active={tradeActive}
					>
						<TradeIcon size={22} />
					</ActionButton>
					<ActionButton
						label={`Buy dev card (${devCardsInBank} left)`}
						onClick={onBuyDevCard}
						disabled={!canBuyDevCard || devCardFlowActive}
					>
						<DevCardIcon size={22} />
					</ActionButton>
					<ActionButton
						label="Build road"
						onClick={() => toggleBuild("road")}
						disabled={
							devCardFlowActive || !canBuild || !hasRolled || !canAffordRoad || !hasRoadPieces
						}
						active={buildMode === "road"}
						count={stock.roads}
					>
						<RoadIcon size={22} color="currentColor" />
					</ActionButton>
					<ActionButton
						label="Build settlement"
						onClick={() => toggleBuild("settlement")}
						disabled={
							devCardFlowActive ||
							!canBuild ||
							!hasRolled ||
							!canAffordSettlement ||
							!hasSettlementPieces
						}
						active={buildMode === "settlement"}
						count={stock.settlements}
					>
						<SettlementIcon size={22} color="currentColor" />
					</ActionButton>
					<ActionButton
						label="Build city"
						onClick={() => toggleBuild("city")}
						disabled={
							devCardFlowActive || !canBuild || !hasRolled || !canAffordCity || !hasCityPieces
						}
						active={buildMode === "city"}
						count={stock.cities}
					>
						<CityIcon size={22} color="currentColor" />
					</ActionButton>
					<ActionButton
						label={turnActionLabel}
						onClick={turnActionHandler}
						disabled={!turnActionEnabled || devCardFlowActive}
					>
						<SkipForward className="size-5" />
					</ActionButton>
				</div>
			</div>
		</div>
	)
}
