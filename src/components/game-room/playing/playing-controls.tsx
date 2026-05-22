import type { GameAction, GamePublicState, PlayerPrivateState } from "@/game/protocol/messages"
import { useCallback, useEffect, useState } from "react"
import { DiscardPanel } from "@/components/game-room/discard-panel"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { resourceCount } from "@/game/state/types"
import {
	BUILD_COSTS,
	emptyHand,
	hasResources,
	type Piece,
	type Resource,
	type ResourceHand,
} from "@/game/types"
import { ActionBar } from "../action-bar"

type PlayingActionBarProps = {
	publicState: GamePublicState
	privateState: Pick<PlayerPrivateState, "productionStock" | "devCards">
	userId: string
	canBuild: boolean
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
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
	const [discardSelection, setDiscardSelection] = useState<ResourceHand>(() => emptyHand())
	const isMyTurn = publicState.currentPlayerId === userId
	const pendingDiscard = publicState.pendingDiscard.includes(userId)
	const discardRequired = pendingDiscard ? Math.floor(resourceCount(hand) / 2) : 0
	const discardSelectedTotal = resourceCount(discardSelection)

	useEffect(() => {
		if (pendingDiscard) setDiscardSelection(emptyHand())
	}, [pendingDiscard])

	const moveToDiscard = useCallback(
		(resource: Resource) => {
			setDiscardSelection(prev => {
				const current = prev[resource] ?? 0
				const inHand = hand[resource]
				if (current >= inHand || discardSelectedTotal >= discardRequired) return prev
				return { ...prev, [resource]: current + 1 }
			})
		},
		[hand, discardRequired, discardSelectedTotal],
	)

	const moveToHand = useCallback((resource: Resource) => {
		setDiscardSelection(prev => {
			const current = prev[resource] ?? 0
			if (current <= 0) return prev
			return { ...prev, [resource]: current - 1 }
		})
	}, [])
	const mustResolveRobber = publicState.pendingDiscard.length > 0 || publicState.pendingRobberMove
	const hasRolled = publicState.lastDice !== null
	const stock = privateState.productionStock
	const canAffordRoad = hasResources(hand, BUILD_COSTS.road)
	const canAffordSettlement = hasResources(hand, BUILD_COSTS.settlement)
	const canAffordCity = hasResources(hand, BUILD_COSTS.city)
	const hasRoadPieces = stock.roads > 0
	const hasSettlementPieces = stock.settlements > 0
	const hasCityPieces = stock.cities > 0
	const devCardsInBank = publicState.devCardsRemaining ?? 0
	const hasSettlementToUpgrade = publicState.buildings.some(
		b => b.playerId === userId && b.kind === "settlement",
	)
	const canBuyDevCard =
		hasResources(hand, BUILD_COSTS.devCard) &&
		devCardsInBank > 0 &&
		isMyTurn &&
		!pendingDiscard &&
		!mustResolveRobber

	return (
		<>
			{pendingDiscard && (
				<DiscardPanel
					required={discardRequired}
					selected={discardSelection}
					onConfirm={cards => sendAction({ type: "discard", cards })}
				/>
			)}
			<ActionBar
				publicState={publicState}
				hand={hand}
				devCards={privateState.devCards}
				hasRolled={hasRolled}
				canRoll={isMyTurn && !pendingDiscard && !mustResolveRobber && !hasRolled}
				canEndTurn={isMyTurn && hasRolled && !pendingDiscard && !mustResolveRobber}
				isMyTurn={isMyTurn}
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
				discardPile={pendingDiscard ? discardSelection : undefined}
				onMoveToDiscard={pendingDiscard ? moveToDiscard : undefined}
				onMoveToHand={pendingDiscard ? moveToHand : undefined}
				canAddToDiscard={discardSelectedTotal < discardRequired}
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
