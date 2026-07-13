import type { Piece } from "@/shared/game/types"
import { ActionButton } from "@/frontend/components/game-room/action-button"
import { CityIcon, DevCardIcon, RoadIcon, SettlementIcon } from "@/frontend/components/game/icons"

type BuildActionButtonsProps = {
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
	stock: { roads: number; settlements: number; cities: number }
	showRoad: boolean
	showSettlement: boolean
	showCity: boolean
	showDevCard: boolean
	canBuildRoad: boolean
	canBuildSettlement: boolean
	canBuildCity: boolean
	canBuyDevCard: boolean
	devCardsInBank: number
	devCardFlowActive: boolean
	onBuyDevCard: () => void
}

/** Build and dev-card actions shown only when affordable and a legal placement exists. */
export function BuildActionButtons({
	buildMode,
	onBuildModeChange,
	stock,
	showRoad,
	showSettlement,
	showCity,
	showDevCard,
	canBuildRoad,
	canBuildSettlement,
	canBuildCity,
	canBuyDevCard,
	devCardsInBank,
	devCardFlowActive,
	onBuyDevCard,
}: BuildActionButtonsProps) {
	const visible = showRoad || showSettlement || showCity || showDevCard
	if (!visible) return null

	function toggleBuild(mode: Piece) {
		onBuildModeChange(buildMode === mode ? null : mode)
	}

	return (
		<div className="flex items-center justify-center gap-1.5">
			{showDevCard && (
				<ActionButton
					label={`Buy dev card (${devCardsInBank} left)`}
					onClick={onBuyDevCard}
					disabled={!canBuyDevCard || devCardFlowActive}
				>
					<DevCardIcon size={20} />
				</ActionButton>
			)}
			{showRoad && (
				<ActionButton
					label="Build road"
					onClick={() => toggleBuild("road")}
					disabled={!canBuildRoad || devCardFlowActive}
					active={buildMode === "road"}
					count={stock.roads}
				>
					<RoadIcon size={20} color="currentColor" />
				</ActionButton>
			)}
			{showSettlement && (
				<ActionButton
					label="Build settlement"
					onClick={() => toggleBuild("settlement")}
					disabled={!canBuildSettlement || devCardFlowActive}
					active={buildMode === "settlement"}
					count={stock.settlements}
				>
					<SettlementIcon size={26} color="currentColor" />
				</ActionButton>
			)}
			{showCity && (
				<ActionButton
					label="Build city"
					onClick={() => toggleBuild("city")}
					disabled={!canBuildCity || devCardFlowActive}
					active={buildMode === "city"}
					count={stock.cities}
				>
					<CityIcon size={20} color="currentColor" />
				</ActionButton>
			)}
		</div>
	)
}
