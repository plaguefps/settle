import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { useState } from "react"
import { BankResourcePicker } from "@/frontend/components/game-room/bank-resource-picker"
import { ResourceClickRow } from "@/frontend/components/game-room/resource-click-row"
import { TradeOfferSummary } from "@/frontend/components/game-room/trade-offer-summary"
import { TradeOfferTimerBar } from "@/frontend/components/game-room/trade-offer-timer"
import { ResourceIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { ScrollArea } from "@/frontend/components/ui/scroll-area"
import { tradeOfferClockState } from "@/frontend/hooks/use-trade-offer-clock"
import { tradeOfferConfirmer, tradeOfferRespondents } from "@/shared/game/trading/trade"
import {
	hasAcceptedTrade,
	tradeOfferAcceptorGive,
	tradeOfferAcceptedIds,
	type TradeOffer,
} from "@/shared/game/trading/trade-offer"
import { emptyHand, RESOURCES, type ResourceHand } from "@/shared/game/types"
import { cn } from "@/shared/lib/utils"

type OutgoingTradePanelProps = {
	publicState: GamePublicState
	userId: UserId
	sendAction: (action: GameAction) => void
	offerNow: number
}

function acceptanceSummary(
	offer: Pick<TradeOffer, "offerAny" | "acceptorGiveByPlayerId" | "request">,
	playerId: UserId,
) {
	if (!hasAcceptedTrade(offer, playerId)) return null
	const give = tradeOfferAcceptorGive(offer, playerId)
	if (offer.offerAny && give) {
		return (
			<span className="inline-flex flex-wrap items-center gap-1">
				{RESOURCES.filter(r => (give[r] ?? 0) > 0).map(r => (
					<ResourceIcon key={r} resource={r} count={give[r]} size={24} />
				))}
			</span>
		)
	}
	return <span className="text-xs text-success">Ready</span>
}

/** UI for outgoing trade panel. */
export function OutgoingTradePanel({
	publicState,
	userId,
	sendAction,
	offerNow,
}: OutgoingTradePanelProps) {
	const managedOffers = publicState.activeTradeOffers.filter(o => tradeOfferConfirmer(o) === userId)

	if (managedOffers.length === 0) return null

	return (
		<ScrollArea className="max-h-48 shrink-0 px-1 py-1 text-game-panel-foreground">
			<div className="flex flex-col gap-2">
				<p className="text-xs font-medium text-game-panel-foreground/80">Your trade offers</p>
				{managedOffers.map(offer => (
					<OutgoingTradeOfferCard
						key={offer.id}
						offer={offer}
						publicState={publicState}
						sendAction={sendAction}
						offerNow={offerNow}
					/>
				))}
			</div>
		</ScrollArea>
	)
}

function OutgoingTradeOfferCard({
	offer,
	publicState,
	sendAction,
	offerNow,
}: {
	offer: TradeOffer
	publicState: GamePublicState
	sendAction: (action: GameAction) => void
	offerNow: number
}) {
	const { expired, secondsLeft, timeProgress } = tradeOfferClockState(offerNow, offer)
	const respondents = tradeOfferRespondents(publicState, offer.fromId)
	const acceptedIds = new Set(tradeOfferAcceptedIds(offer))
	const declinedIds = new Set(offer.declinedBy)
	const acceptorIds = tradeOfferAcceptedIds(offer)
	const [confirmTakeFor, setConfirmTakeFor] = useState<UserId | null>(null)
	const [confirmTake, setConfirmTake] = useState<ResourceHand>(() => emptyHand())

	function handleConfirmTrade(acceptorId: UserId) {
		if (offer.requestAny) {
			setConfirmTakeFor(acceptorId)
			setConfirmTake(emptyHand())
			return
		}
		sendAction({
			type: "confirm_trade",
			offerId: offer.id,
			withPlayerId: acceptorId,
		})
	}

	return (
		<div
			className={cn(
				"game-chrome-surface space-y-2 rounded-xl p-3 text-game-chrome-foreground",
				expired && "opacity-60",
			)}
		>
			<div className="space-y-1">
				<p
					className={cn(
						"text-sm font-medium",
						expired
							? "text-warning"
							: secondsLeft <= 3
								? "text-warning"
								: "text-game-chrome-foreground",
					)}
				>
					{offer.toId ? "Counter-offer" : "Open offer"} — {expired ? "Expired" : `${secondsLeft}s`}
				</p>
				<TradeOfferTimerBar expired={expired} timeProgress={timeProgress} />
			</div>
			<div className="text-sm">
				<TradeOfferSummary offer={offer} />
			</div>
			<ul className="space-y-1 text-xs">
				{respondents.map(respondentId => {
					const name =
						publicState.players.find(p => p.userId === respondentId)?.displayName ?? "Player"
					const accepted = acceptedIds.has(respondentId)
					const declined = declinedIds.has(respondentId)
					const status = declined ? "Declined" : accepted ? "Accepted" : "Waiting"
					return (
						<li
							key={respondentId}
							className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-2 py-1"
						>
							<span>
								<span className="font-medium">{name}</span>
								<span
									className={cn(
										"ml-2",
										declined && "text-destructive",
										accepted && "text-success",
										!declined && !accepted && "text-muted-foreground",
									)}
								>
									{status}
								</span>
							</span>
							{accepted && acceptanceSummary(offer, respondentId)}
						</li>
					)
				})}
			</ul>
			{confirmTakeFor && offer.requestAny && !expired && (
				<div className="rounded-lg border border-dashed border-border p-2">
					<p className="mb-2 text-xs text-muted-foreground">Choose what you take:</p>
					<BankResourcePicker
						onPick={resource =>
							setConfirmTake(prev => ({
								...prev,
								[resource]: (prev[resource] ?? 0) + 1,
							}))
						}
					/>
					<ResourceClickRow
						counts={confirmTake}
						onResourceClick={resource => {
							setConfirmTake(prev => {
								const cur = prev[resource] ?? 0
								if (cur > 0) return { ...prev, [resource]: cur - 1 }
								return prev
							})
						}}
						emptyMessage="Pick resources above"
						variant="selected"
					/>
					<div className="mt-2 flex gap-2">
						<Button
							type="button"
							size="sm"
							disabled={RESOURCES.every(r => (confirmTake[r] ?? 0) <= 0)}
							onClick={() => {
								sendAction({
									type: "confirm_trade",
									offerId: offer.id,
									withPlayerId: confirmTakeFor,
									take: confirmTake,
								})
								setConfirmTakeFor(null)
								setConfirmTake(emptyHand())
							}}
						>
							Confirm
						</Button>
						<Button
							type="button"
							size="sm"
							variant="ghost"
							onClick={() => {
								setConfirmTakeFor(null)
								setConfirmTake(emptyHand())
							}}
						>
							Cancel
						</Button>
					</div>
				</div>
			)}
			{acceptorIds.length > 0 && !expired && (
				<div className="flex flex-wrap gap-2">
					{acceptorIds.map(acceptorId => {
						const name =
							publicState.players.find(p => p.userId === acceptorId)?.displayName ?? "Player"
						return (
							<Button
								key={acceptorId}
								type="button"
								size="sm"
								onClick={() => handleConfirmTrade(acceptorId)}
							>
								Confirm with {name}
							</Button>
						)
					})}
					<Button
						type="button"
						size="sm"
						variant="ghost"
						onClick={() => sendAction({ type: "cancel_trade", offerId: offer.id })}
					>
						Cancel
					</Button>
				</div>
			)}
			{acceptorIds.length === 0 && !expired && (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					onClick={() => sendAction({ type: "cancel_trade", offerId: offer.id })}
				>
					Cancel offer
				</Button>
			)}
		</div>
	)
}
