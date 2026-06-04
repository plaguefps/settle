import type { DevCardFlow } from "@/frontend/hooks/use-dev-card-flow"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { useCallback, useEffect, useState } from "react"
import { ActionBar } from "@/frontend/components/game-room/action-bar"
import { DevCardResourceArea } from "@/frontend/components/game-room/dev-card-resource-area"
import { DiscardPanel } from "@/frontend/components/game-room/discard-panel"
import { IncomingTradePanel } from "@/frontend/components/game-room/incoming-trade-panel"
import { OutgoingTradePanel } from "@/frontend/components/game-room/outgoing-trade-panel"
import { TradePanel } from "@/frontend/components/game-room/trade-panel"
import {
	computeBankTradeValidity,
	emptyTradeHand,
	TradeResourceArea,
} from "@/frontend/components/game-room/trade-resource-area"
import { TurnTimerDisplay } from "@/frontend/components/game-room/turn-timer-display"
import { resourceCount } from "@/shared/game/core/state-types"
import {
	canCompleteTurnFromPublic,
	canPostRollActionFromPublic,
	hasTurnBlockingPendingFromPublic,
} from "@/shared/game/playing-turn-blockers"
import { sumHand } from "@/shared/game/trading/trade"
import {
	BUILD_COSTS,
	emptyHand,
	hasResources,
	type Piece,
	type Resource,
	type ResourceHand,
} from "@/shared/game/types"
type PlayingActionBarProps = {
	publicState: GamePublicState
	privateState: Pick<PlayerPrivateState, "productionStock" | "devCards">
	userId: string
	canBuild: boolean
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
	hand: ResourceHand
	sendAction: (action: GameAction) => void
	devCardFlow: DevCardFlow
	devCardFlowActive: boolean
	canPlayDevCard: (card: PlayerPrivateState["devCards"][number]) => boolean
	confirmDevCardId: string | null
	onDevCardClick: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm: () => void
	onDevCardCancel: () => void
	onDevCardBankPick: (resource: Resource) => void
	onDevCardRemovePick: (resource: Resource) => void
	onDevCardResourceConfirm: () => void
}

function resetTradeState() {
	return {
		give: emptyTradeHand(),
		receive: emptyTradeHand(),
		offerAny: false,
		requestAny: false,
		counterParentId: null as string | null,
	}
}

/** UI for playing action bar. */
export function PlayingActionBar({
	publicState,
	privateState,
	userId,
	canBuild,
	buildMode,
	onBuildModeChange,
	hand,
	sendAction,
	devCardFlow,
	devCardFlowActive,
	canPlayDevCard,
	confirmDevCardId,
	onDevCardClick,
	onDevCardConfirm,
	onDevCardCancel,
	onDevCardBankPick,
	onDevCardRemovePick,
	onDevCardResourceConfirm,
}: PlayingActionBarProps) {
	const [tradeOpen, setTradeOpen] = useState(false)
	const [tradeGive, setTradeGive] = useState<ResourceHand>(() => emptyTradeHand())
	const [tradeReceive, setTradeReceive] = useState<ResourceHand>(() => emptyTradeHand())
	const [offerAny, setOfferAny] = useState(false)
	const [requestAny, setRequestAny] = useState(false)
	const [counterParentId, setCounterParentId] = useState<string | null>(null)

	const [discardSelection, setDiscardSelection] = useState<ResourceHand>(() => emptyHand())
	const isMyTurn = publicState.currentPlayerId === userId
	const pendingDiscard = publicState.pendingDiscard.includes(userId)
	const discardRequired = pendingDiscard ? Math.floor(resourceCount(hand) / 2) : 0
	const discardSelectedTotal = resourceCount(discardSelection)

	const closeTrade = useCallback(() => {
		setTradeOpen(false)
		const reset = resetTradeState()
		setTradeGive(reset.give)
		setTradeReceive(reset.receive)
		setOfferAny(reset.offerAny)
		setRequestAny(reset.requestAny)
		setCounterParentId(reset.counterParentId)
	}, [])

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

	const mustResolveRobber = hasTurnBlockingPendingFromPublic(publicState)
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
		canPostRollActionFromPublic(publicState, userId)

	const canTrade =
		(canPostRollActionFromPublic(publicState, userId) || counterParentId !== null) &&
		!devCardFlowActive

	const onReceiveClick = (resource: Resource) => {
		if (requestAny) return
		setTradeReceive(prev => ({
			...prev,
			[resource]: (prev[resource] ?? 0) + 1,
		}))
	}

	const onHandGiveClick = (resource: Resource) => {
		if (offerAny) return
		const inHand = (hand[resource] ?? 0) - (tradeGive[resource] ?? 0)
		if (inHand <= 0) return
		setTradeGive(prev => ({
			...prev,
			[resource]: (prev[resource] ?? 0) + 1,
		}))
	}

	const bankValid =
		isMyTurn &&
		!counterParentId &&
		computeBankTradeValidity(publicState, userId, hand, tradeGive, tradeReceive)

	const playersValid =
		(isMyTurn || counterParentId !== null) &&
		(offerAny || sumHand(tradeGive) > 0) &&
		(requestAny || sumHand(tradeReceive) > 0) &&
		(!offerAny ? hasResources(hand, tradeGive) : true)

	const toggleTrade = () => {
		if (tradeOpen) closeTrade()
		else if (canTrade || !isMyTurn) setTradeOpen(true)
	}

	const handleCounter = (parentId: string | null) => {
		setCounterParentId(parentId)
		const reset = resetTradeState()
		setTradeGive(reset.give)
		setTradeReceive(reset.receive)
		setOfferAny(reset.offerAny)
		setRequestAny(reset.requestAny)
		setTradeOpen(true)
	}

	const handleBankTrade = () => {
		sendAction({
			type: "bank_trade",
			give: tradeGive,
			receive: tradeReceive,
		})
		closeTrade()
	}

	const handlePlayerTrade = () => {
		if (counterParentId) {
			sendAction({
				type: "counter_trade",
				parentOfferId: counterParentId,
				offer: tradeGive,
				request: tradeReceive,
				offerAny,
				requestAny,
			})
		} else {
			sendAction({
				type: "offer_trade",
				offer: tradeGive,
				request: tradeReceive,
				offerAny,
				requestAny,
			})
		}
		closeTrade()
	}

	const handleEndTurn = () => {
		onBuildModeChange(null)
		sendAction({ type: "end_turn" })
	}

	const handleMysteryGive = () => {
		setOfferAny(v => !v)
		if (!offerAny) setTradeGive(emptyTradeHand())
	}

	const handleMysteryRequest = () => {
		setRequestAny(v => !v)
		if (!requestAny) setTradeReceive(emptyTradeHand())
	}

	const handleRemoveFromGive = (r: Resource) => {
		setTradeGive(prev => {
			const c = prev[r] ?? 0
			if (c <= 0) return prev
			return { ...prev, [r]: c - 1 }
		})
	}

	const handleRemoveFromReceive = (r: Resource) => {
		setTradeReceive(prev => {
			const c = prev[r] ?? 0
			if (c <= 0) return prev
			return { ...prev, [r]: c - 1 }
		})
	}

	return (
		<>
			<OutgoingTradePanel publicState={publicState} userId={userId} sendAction={sendAction} />
			<IncomingTradePanel
				publicState={publicState}
				userId={userId}
				hand={hand}
				sendAction={sendAction}
				onCounter={handleCounter}
			/>
			{pendingDiscard && (
				<div className="flex flex-col gap-2">
					<TurnTimerDisplay turnDeadlineMs={publicState.turnDeadlineMs} isMyTurn />
					<DiscardPanel
						required={discardRequired}
						selected={discardSelection}
						onConfirm={cards => sendAction({ type: "discard", cards })}
					/>
				</div>
			)}
			{tradeOpen && (
				<TradePanel
					showBank={isMyTurn && !counterParentId}
					bankEnabled={bankValid}
					playersEnabled={playersValid}
					counterMode={counterParentId !== null}
					onBank={handleBankTrade}
					onPlayers={handlePlayerTrade}
					onCancel={closeTrade}
				/>
			)}
			<ActionBar
				publicState={publicState}
				hand={hand}
				devCards={privateState.devCards}
				hasRolled={hasRolled}
				canRoll={isMyTurn && !pendingDiscard && !mustResolveRobber && !hasRolled}
				canEndTurn={canCompleteTurnFromPublic(publicState, userId)}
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
				onEndTurn={handleEndTurn}
				onTradeClick={toggleTrade}
				tradeActive={tradeOpen}
				canTrade={canTrade && !pendingDiscard}
				devCardFlowActive={devCardFlowActive}
				canPlayDevCard={canPlayDevCard}
				confirmDevCardId={confirmDevCardId}
				onDevCardClick={onDevCardClick}
				onDevCardConfirm={onDevCardConfirm}
				onDevCardCancel={onDevCardCancel}
				devCardArea={
					devCardFlow.step === "monopoly" || devCardFlow.step === "year_of_plenty" ? (
						<DevCardResourceArea
							mode={devCardFlow.step}
							publicState={publicState}
							selected={devCardFlow.resources}
							onBankPick={onDevCardBankPick}
							onRemovePick={onDevCardRemovePick}
							onConfirm={onDevCardResourceConfirm}
							onCancel={onDevCardCancel}
						/>
					) : undefined
				}
				tradeArea={
					tradeOpen ? (
						<TradeResourceArea
							hand={hand}
							give={tradeGive}
							receive={tradeReceive}
							offerAny={offerAny}
							requestAny={requestAny}
							onReceiveClick={onReceiveClick}
							onHandGiveClick={onHandGiveClick}
							onMysteryGive={handleMysteryGive}
							onMysteryRequest={handleMysteryRequest}
							onRemoveFromGive={handleRemoveFromGive}
							onRemoveFromReceive={handleRemoveFromReceive}
						/>
					) : undefined
				}
				discardPile={pendingDiscard ? discardSelection : undefined}
				onMoveToDiscard={pendingDiscard ? moveToDiscard : undefined}
				onMoveToHand={pendingDiscard ? moveToHand : undefined}
				canAddToDiscard={discardSelectedTotal < discardRequired}
			/>
		</>
	)
}
