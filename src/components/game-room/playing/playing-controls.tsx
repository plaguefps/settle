import { useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ActionBar } from "../action-bar"
import type { GameAction, GamePublicState } from "@/game/protocol/messages"
import { BUILD_COSTS, hasResources, type ResourceHand } from "@/game/types"
import { resourceCount } from "@/game/state/types"

type BuildMode = "road" | "settlement" | "city"

type PlayingActionBarProps = {
	publicState: GamePublicState
	privateState: {
		productionStock: { roads: number; settlements: number; cities: number }
		devCards: { id: string }[]
	}
	userId: string
	canBuild: boolean
	buildMode: BuildMode | null
	onBuildModeChange: (mode: BuildMode | null) => void
	hand: ResourceHand
	sendAction: (action: GameAction) => void
}

export function PlayingActionBar({
	publicState,
	privateState,
	userId,
	canBuild,
	buildMode,
	onBuildModeChange,
	hand,
	sendAction,
}: PlayingActionBarProps) {
	const [tradeOpen, setTradeOpen] = useState(false)
	const isMyTurn = publicState.currentPlayerId === userId
	const pendingDiscard = publicState.pendingDiscard.includes(userId)
	const mustResolveRobber =
		publicState.pendingDiscard.length > 0 || publicState.pendingRobberMove
	const hasRolled = publicState.lastDice !== null
	const discardRequired = pendingDiscard ? Math.floor(resourceCount(hand) / 2) : 0
	const stock = privateState.productionStock
	const canAffordRoad = hasResources(hand, BUILD_COSTS.road)
	const canAffordSettlement = hasResources(hand, BUILD_COSTS.settlement)
	const canAffordCity = hasResources(hand, BUILD_COSTS.city)
	const hasRoadPieces = stock.roads > 0
	const hasSettlementPieces = stock.settlements > 0
	const hasCityPieces = stock.cities > 0
	const devCardsInBank = publicState.devCardsRemaining ?? 0
	const hasSettlementToUpgrade = publicState.buildings.some(
		(b) => b.playerId === userId && b.kind === "settlement",
	)
	const canMoveRobber =
		isMyTurn &&
		(publicState.pendingRobberMove ?? false) &&
		publicState.pendingDiscard.length === 0
	const canBuyDevCard =
		hasResources(hand, BUILD_COSTS.devCard) &&
		devCardsInBank > 0 &&
		isMyTurn &&
		!pendingDiscard &&
		!mustResolveRobber

	return (
		<>
			<ActionBar
				publicState={publicState}
				hand={hand}
				devCardCount={privateState.devCards.length}
				hasRolled={hasRolled}
				canRoll={isMyTurn && !pendingDiscard && !mustResolveRobber && !hasRolled}
				canEndTurn={isMyTurn && hasRolled && !pendingDiscard && !mustResolveRobber}
				canBuild={canBuild}
				buildMode={buildMode}
				onBuildModeChange={onBuildModeChange}
				stock={stock}
				canAffordRoad={canAffordRoad}
				canAffordSettlement={canAffordSettlement}
				canAffordCity={canAffordCity && hasSettlementToUpgrade}
				hasRoadPieces={hasRoadPieces}
				hasSettlementPieces={hasSettlementPieces}
				hasCityPieces={hasCityPieces}
				canBuyDevCard={canBuyDevCard}
				devCardsInBank={devCardsInBank}
				onRollDice={() => sendAction({ type: "roll_dice" })}
				onBuyDevCard={() => sendAction({ type: "buy_dev_card" })}
				onEndTurn={() => {
					onBuildModeChange(null)
					sendAction({ type: "end_turn" })
				}}
				onTradeClick={() => setTradeOpen(true)}
			/>

			<Dialog open={tradeOpen} onOpenChange={setTradeOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Trade</DialogTitle>
					</DialogHeader>
					<p className="text-sm text-muted-foreground">Trading UI coming soon.</p>
				</DialogContent>
			</Dialog>
		</>
	)
}
