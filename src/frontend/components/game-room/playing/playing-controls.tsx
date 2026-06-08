import type { DevCardFlow } from "@/frontend/hooks/use-dev-card-flow"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { useCallback, useEffect, useMemo, useState } from "react"
import { BuildActionButtons } from "@/frontend/components/game-room/build-action-buttons"
import { DevCardResourceArea } from "@/frontend/components/game-room/dev-card-resource-area"
import { DiceDisplay } from "@/frontend/components/game-room/dice-display"
import { DiscardPanel } from "@/frontend/components/game-room/discard-panel"
import { DockContextPanel } from "@/frontend/components/game-room/dock-context-panel"
import { IncomingTradePanel } from "@/frontend/components/game-room/incoming-trade-panel"
import { OutgoingTradePanel } from "@/frontend/components/game-room/outgoing-trade-panel"
import { PersistentTurnActions } from "@/frontend/components/game-room/persistent-turn-actions"
import { TradePanel } from "@/frontend/components/game-room/trade-panel"
import {
	computeBankTradeValidity,
	emptyTradeHand,
	TradeResourceArea,
} from "@/frontend/components/game-room/trade-resource-area"
import { TurnTimerDisplay } from "@/frontend/components/game-room/turn-timer-display"
import { ResourceDock } from "@/frontend/components/game-shell/resource-dock"
import { canPlayDevCard } from "@/frontend/hooks/use-dev-card-flow"
import {
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
} from "@/shared/game/building/validators"
import { resourceCount } from "@/shared/game/core/state-types"
import {
	canCompleteTurnFromPublic,
	canPostRollActionFromPublic,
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
	displayHand: ResourceHand
	canBuild: boolean
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
	hand: ResourceHand
	sendAction: (action: GameAction) => void
	devCardFlow: DevCardFlow
	devCardFlowActive: boolean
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

/** Playing-phase dock: timer, dice, resources, contextual panels, and actions. */
export function PlayingActionBar({
	publicState,
	privateState,
	userId,
	displayHand,
	canBuild,
	buildMode,
	onBuildModeChange,
	hand,
	sendAction,
	devCardFlow,
	devCardFlowActive,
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

	const hasRolled = publicState.lastDice !== null
	const mustResolveRobber = publicState.pendingRobberMove && isMyTurn
	const canRoll = isMyTurn && !pendingDiscard && !mustResolveRobber && !hasRolled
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

	const placementState = useMemo(
		() => ({ roads: publicState.roads, buildings: publicState.buildings }),
		[publicState.roads, publicState.buildings],
	)
	const hasValidRoadPlacement = useMemo(
		() => listBuildableRoadEdges(placementState, userId).length > 0,
		[placementState, userId],
	)
	const hasValidSettlementPlacement = useMemo(
		() => listBuildableSettlementIntersections(placementState, userId, false).length > 0,
		[placementState, userId],
	)

	const canBuyDevCard =
		hasResources(hand, BUILD_COSTS.devCard) &&
		devCardsInBank > 0 &&
		canPostRollActionFromPublic(publicState, userId)

	const canTrade =
		(canPostRollActionFromPublic(publicState, userId) || counterParentId !== null) &&
		!devCardFlowActive

	const canBuildRoad = canBuild && hasRolled && canAffordRoad && hasRoadPieces
	const canBuildSettlement = canBuild && hasRolled && canAffordSettlement && hasSettlementPieces
	const canBuildCity =
		canBuild && hasRolled && canAffordCity && hasSettlementToUpgrade && hasCityPieces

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

	const devCardArea =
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

	const tradeArea = tradeOpen ? (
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
				<DiscardPanel
					required={discardRequired}
					selected={discardSelection}
					onConfirm={cards => sendAction({ type: "discard", cards })}
				/>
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

			<div className="flex w-full flex-col gap-2">
				<DockContextPanel
					hand={hand}
					devCards={privateState.devCards}
					tradeArea={tradeArea}
					devCardArea={devCardArea}
					discardPile={pendingDiscard ? discardSelection : undefined}
					onMoveToDiscard={pendingDiscard ? moveToDiscard : undefined}
					onMoveToHand={pendingDiscard ? moveToHand : undefined}
					canAddToDiscard={discardSelectedTotal < discardRequired}
				/>

				<div className="relative min-h-14 w-full">
					<div className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2">
						<div className="relative">
							<div className="flex flex-col items-center gap-1">
								<BuildActionButtons
									buildMode={buildMode}
									onBuildModeChange={onBuildModeChange}
									stock={stock}
									showRoad={canAffordRoad && hasRoadPieces && hasValidRoadPlacement}
									showSettlement={
										canAffordSettlement && hasSettlementPieces && hasValidSettlementPlacement
									}
									showCity={canAffordCity && hasSettlementToUpgrade && hasCityPieces}
									showDevCard={hasResources(hand, BUILD_COSTS.devCard) && devCardsInBank > 0}
									canBuildRoad={canBuildRoad}
									canBuildSettlement={canBuildSettlement}
									canBuildCity={canBuildCity}
									canBuyDevCard={canBuyDevCard}
									devCardsInBank={devCardsInBank}
									devCardFlowActive={devCardFlowActive}
									onBuyDevCard={() => sendAction({ type: "buy_dev_card" })}
								/>
								<ResourceDock
									hand={displayHand}
									viewerUserId={userId}
									devCards={privateState.devCards}
									canPlayDevCard={card =>
										canPlayDevCard(publicState, userId, card, devCardFlowActive)
									}
									confirmDevCardId={confirmDevCardId}
									onDevCardClick={onDevCardClick}
									onDevCardConfirm={onDevCardConfirm}
									onDevCardCancel={onDevCardCancel}
								/>
							</div>
							<div className="absolute bottom-0 left-full ml-2">
								<PersistentTurnActions
									tradeActive={tradeOpen}
									canTrade={canTrade && !pendingDiscard}
									canEndTurn={canCompleteTurnFromPublic(publicState, userId)}
									devCardFlowActive={devCardFlowActive}
									onTradeClick={toggleTrade}
									onEndTurn={handleEndTurn}
								/>
							</div>
						</div>
					</div>

					<div className="absolute right-0 bottom-0 flex items-center gap-2">
						<TurnTimerDisplay turnDeadlineMs={publicState.turnDeadlineMs} isMyTurn={isMyTurn} />
						<DiceDisplay
							lastDice={publicState.lastDice}
							bobbing={canRoll}
							canRoll={canRoll}
							onRollDice={() => sendAction({ type: "roll_dice" })}
						/>
					</div>
				</div>
			</div>
		</>
	)
}
