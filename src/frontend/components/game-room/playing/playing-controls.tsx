import type { BuildPlacementPolicy } from "@/frontend/components/board/build-placement-policy"
import type { PendingBuildConfirm } from "@/frontend/hooks/room-game-board-types"
import type { DevCardFlow } from "@/frontend/hooks/use-dev-card-flow"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { useHotkeys } from "@tanstack/react-hotkeys"
import { useMemo, useState } from "react"
import { ActionHint } from "@/frontend/components/game-room/action-hint"
import { BuildActionButtons } from "@/frontend/components/game-room/build-action-buttons"
import { DevCardResourceArea } from "@/frontend/components/game-room/dev-card-resource-area"
import { DiceDisplay, idleDiceForRoom } from "@/frontend/components/game-room/dice-display"
import { DiscardPanel } from "@/frontend/components/game-room/discard-panel"
import { DockContextPanel } from "@/frontend/components/game-room/dock-context-panel"
import {
	IncomingTradePanel,
	listVisibleIncomingOffers,
} from "@/frontend/components/game-room/incoming-trade-panel"
import { OutgoingTradePanel } from "@/frontend/components/game-room/outgoing-trade-panel"
import { PersistentTurnActions } from "@/frontend/components/game-room/persistent-turn-actions"
import { PlayingDevCardRail } from "@/frontend/components/game-room/playing/playing-dev-card-rail"
import { useDiscardSelection } from "@/frontend/components/game-room/playing/use-discard-selection"
import { useTradeDockState } from "@/frontend/components/game-room/playing/use-trade-dock-state"
import { useRoomActionFeedback } from "@/frontend/components/game-room/room-action-feedback-context"
import { TradePanel } from "@/frontend/components/game-room/trade-panel"
import {
	computeBankTradeValidity,
	TradeResourceArea,
} from "@/frontend/components/game-room/trade-resource-area"
import { TurnTimerDisplay } from "@/frontend/components/game-room/turn-timer-display"
import { ResourceDock } from "@/frontend/components/game-shell/resource-dock"
import { useDisplayHandContext } from "@/frontend/game-animation/display-hand-context"
import { useTradeOfferNow } from "@/frontend/hooks/use-trade-offer-clock"
import { resourceCount } from "@/shared/game/core/state-types"
import {
	canCompleteTurnFromPublic,
	canPostRollActionFromPublic,
	canRollDiceFromPublic,
} from "@/shared/game/playing-turn-blockers"
import {
	sumHand,
	tradeOfferConfirmer,
	concretePlayerTradeSidesValid,
} from "@/shared/game/trading/trade"
import { hasAcceptedTrade } from "@/shared/game/trading/trade-offer"
import { BUILD_COSTS, emptyHand, hasResources, type Piece } from "@/shared/game/types"

type PlayingActionBarProps = {
	publicState: GamePublicState
	privateState: Pick<PlayerPrivateState, "productionStock" | "devCards">
	userId: UserId
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
	placementPolicy: BuildPlacementPolicy
	sendAction: (action: GameAction) => void
	devCardFlow: DevCardFlow
	devCardFlowActive: boolean
	confirmDevCardId: string | null
	onDevCardClick: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm: () => void
	onDevCardCancel: () => void
	onDevCardBankPick: (resource: import("@/shared/game/types").Resource) => void
	onDevCardRemovePick: (resource: import("@/shared/game/types").Resource) => void
	onDevCardResourceConfirm: () => void
	pendingBuildConfirm: PendingBuildConfirm | null
	clearPendingBuildConfirm: () => void
}

/** Playing-phase dock: timer, dice, resources, contextual panels, and actions. */
export function PlayingActionBar({
	publicState,
	privateState,
	userId,
	buildMode,
	onBuildModeChange,
	placementPolicy,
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
	pendingBuildConfirm,
	clearPendingBuildConfirm,
}: PlayingActionBarProps) {
	const { actionHint } = useRoomActionFeedback()
	const { displayHand, serverHand: hand } = useDisplayHandContext()
	const trade = useTradeDockState()
	const [openAcceptId, setOpenAcceptId] = useState<string | null>(null)
	const [acceptGive, setAcceptGive] = useState(() => emptyHand())

	const isMyTurn = publicState.currentPlayerId === userId
	const pendingDiscard = publicState.pendingDiscard.includes(userId)
	const discardRequired = pendingDiscard ? Math.floor(resourceCount(hand) / 2) : 0
	const { discardSelection, discardSelectedTotal, moveToDiscard, moveToHand } = useDiscardSelection(
		pendingDiscard,
		hand,
		discardRequired,
	)

	const canRoll = canRollDiceFromPublic(publicState, userId)
	const stock = privateState.productionStock
	const devCardsInBank = publicState.devCardsRemaining ?? 0

	const canBuyDevCard =
		hasResources(hand, BUILD_COSTS.devCard) &&
		devCardsInBank > 0 &&
		canPostRollActionFromPublic(publicState, userId)

	const canTrade =
		(canPostRollActionFromPublic(publicState, userId) || trade.counterParentId !== null) &&
		!devCardFlowActive

	const bankValid =
		isMyTurn &&
		!trade.counterParentId &&
		computeBankTradeValidity(publicState, userId, hand, trade.tradeGive, trade.tradeReceive)

	const playersValid =
		(isMyTurn || trade.counterParentId !== null) &&
		(trade.offerAny || sumHand(trade.tradeGive) > 0) &&
		(trade.requestAny || sumHand(trade.tradeReceive) > 0) &&
		(!trade.offerAny ? hasResources(hand, trade.tradeGive) : true) &&
		concretePlayerTradeSidesValid(
			trade.tradeGive,
			trade.tradeReceive,
			trade.offerAny,
			trade.requestAny,
		)

	const toggleTrade = () => {
		if (trade.tradeOpen) trade.closeTrade()
		else if (canTrade || !isMyTurn) trade.setTradeOpen(true)
	}

	const handleBankTrade = () => {
		sendAction({
			type: "bank_trade",
			give: trade.tradeGive,
			receive: trade.tradeReceive,
		})
		trade.closeTrade()
	}

	const handlePlayerTrade = () => {
		if (trade.counterParentId) {
			sendAction({
				type: "counter_trade",
				parentOfferId: trade.counterParentId,
				offer: trade.tradeGive,
				request: trade.tradeReceive,
				offerAny: trade.offerAny,
				requestAny: trade.requestAny,
			})
		} else {
			sendAction({
				type: "offer_trade",
				offer: trade.tradeGive,
				request: trade.tradeReceive,
				offerAny: trade.offerAny,
				requestAny: trade.requestAny,
			})
		}
		trade.closeTrade()
	}

	const handleEndTurn = () => {
		onBuildModeChange(null)
		sendAction({ type: "end_turn" })
	}

	const canEndTurn = canCompleteTurnFromPublic(publicState, userId)
	const tradeEligible = (canTrade && !pendingDiscard) || trade.tradeOpen
	const tradeEnabled = !devCardFlowActive && tradeEligible
	const endTurnEnabled = !devCardFlowActive && canEndTurn
	const spaceEnabled = !devCardFlowActive && (canRoll || canEndTurn)

	const visibleIncomingOffers = useMemo(
		() => listVisibleIncomingOffers(publicState, userId),
		[publicState, userId],
	)
	const pendingIncomingOffers = useMemo(
		() => visibleIncomingOffers.filter(o => !hasAcceptedTrade(o, userId)),
		[visibleIncomingOffers, userId],
	)
	const managedOutgoingOffers = useMemo(
		() => publicState.activeTradeOffers.filter(o => tradeOfferConfirmer(o) === userId),
		[publicState.activeTradeOffers, userId],
	)
	const offerClockActive =
		pendingIncomingOffers.length > 0 || managedOutgoingOffers.length > 0 || openAcceptId !== null
	const offerNow = useTradeOfferNow(offerClockActive)
	const declineableOffer = pendingIncomingOffers.find(
		o => openAcceptId !== o.id && o.expiresAt > offerNow,
	)

	const escapeEnabled =
		openAcceptId !== null || pendingBuildConfirm !== null || declineableOffer !== undefined

	const handleEscape = () => {
		if (openAcceptId !== null) {
			setOpenAcceptId(null)
			setAcceptGive(emptyHand())
			return
		}
		if (pendingBuildConfirm !== null) {
			clearPendingBuildConfirm()
			return
		}
		if (declineableOffer) {
			sendAction({ type: "reject_trade", offerId: declineableOffer.id })
		}
	}

	useHotkeys([
		{ hotkey: "T", callback: toggleTrade, options: { enabled: tradeEnabled } },
		{
			hotkey: "Space",
			callback: () => (canRoll ? sendAction({ type: "roll_dice" }) : handleEndTurn()),
			options: { enabled: spaceEnabled },
		},
		{ hotkey: "Escape", callback: handleEscape, options: { enabled: escapeEnabled } },
	])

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

	const tradeArea = trade.tradeOpen ? (
		<TradeResourceArea
			hand={hand}
			give={trade.tradeGive}
			receive={trade.tradeReceive}
			offerAny={trade.offerAny}
			requestAny={trade.requestAny}
			onReceiveClick={trade.onReceiveClick}
			onHandGiveClick={resource => trade.onHandGiveClick(hand, resource)}
			onMysteryGive={trade.handleMysteryGive}
			onMysteryRequest={trade.handleMysteryRequest}
			onRemoveFromGive={trade.handleRemoveFromGive}
			onRemoveFromReceive={trade.handleRemoveFromReceive}
		/>
	) : undefined

	return (
		<div className="relative">
			<ActionHint
				message={actionHint}
				className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-full max-w-xs -translate-x-1/2 text-center text-xs text-amber-200/80"
			/>
			<OutgoingTradePanel
				publicState={publicState}
				userId={userId}
				sendAction={sendAction}
				offerNow={offerNow}
			/>
			<IncomingTradePanel
				publicState={publicState}
				userId={userId}
				hand={hand}
				sendAction={sendAction}
				onCounter={trade.handleCounter}
				offerNow={offerNow}
				openAcceptId={openAcceptId}
				setOpenAcceptId={setOpenAcceptId}
				acceptGive={acceptGive}
				setAcceptGive={setAcceptGive}
			/>
			{pendingDiscard && (
				<DiscardPanel
					required={discardRequired}
					selected={discardSelection}
					onConfirm={cards => sendAction({ type: "discard", cards })}
				/>
			)}
			{trade.tradeOpen && (
				<TradePanel
					showBank={isMyTurn && !trade.counterParentId}
					bankEnabled={bankValid}
					playersEnabled={playersValid}
					counterMode={trade.counterParentId !== null}
					onBank={handleBankTrade}
					onPlayers={handlePlayerTrade}
					onCancel={trade.closeTrade}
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
					<PlayingDevCardRail
						devCards={privateState.devCards}
						publicState={publicState}
						userId={userId}
						devCardFlowActive={devCardFlowActive}
						confirmDevCardId={confirmDevCardId}
						onDevCardClick={onDevCardClick}
						onDevCardConfirm={onDevCardConfirm}
						onDevCardCancel={onDevCardCancel}
					/>
					<div className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2">
						<div className="relative">
							<div className="flex flex-col items-center gap-1">
								<BuildActionButtons
									buildMode={buildMode}
									onBuildModeChange={onBuildModeChange}
									stock={stock}
									showRoad={placementPolicy.dock.showRoad}
									showSettlement={placementPolicy.dock.showSettlement}
									showCity={placementPolicy.dock.showCity}
									showDevCard={hasResources(hand, BUILD_COSTS.devCard) && devCardsInBank > 0}
									canBuildRoad={placementPolicy.canBuildRoadNow}
									canBuildSettlement={placementPolicy.canBuildSettlementNow}
									canBuildCity={placementPolicy.canBuildCityNow}
									canBuyDevCard={canBuyDevCard}
									devCardsInBank={devCardsInBank}
									devCardFlowActive={devCardFlowActive}
									onBuyDevCard={() => sendAction({ type: "buy_dev_card" })}
								/>
								<ResourceDock hand={displayHand} viewerUserId={userId} />
							</div>
							<div className="absolute bottom-0 left-full ml-2">
								<PersistentTurnActions
									tradeActive={trade.tradeOpen}
									tradeEnabled={tradeEnabled}
									endTurnEnabled={endTurnEnabled}
									onTradeClick={toggleTrade}
									onEndTurn={handleEndTurn}
								/>
							</div>
						</div>
					</div>

					<div className="absolute right-0 bottom-0 flex items-center gap-2">
						<TurnTimerDisplay turnDeadlineMs={publicState.turnDeadlineMs} isMyTurn={isMyTurn} />
						<DiceDisplay
							displayDice={publicState.lastDice ?? idleDiceForRoom(publicState.roomId)}
							isBeforeFirstRoll={publicState.lastDice === null}
							bobbing={canRoll}
							canRoll={canRoll}
							onRollDice={() => sendAction({ type: "roll_dice" })}
						/>
					</div>
				</div>
			</div>
		</div>
	)
}
