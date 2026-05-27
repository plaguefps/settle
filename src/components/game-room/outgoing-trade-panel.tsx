import type { GameAction, GamePublicState } from "@/game/protocol/messages"
import type { TradeOffer } from "@/game/rules/trade-offer"
import { useEffect, useState } from "react"
import { MysteryCardIcon, ResourceIcon } from "@/components/game/icons"
import { Button } from "@/components/ui/button"
import { tradeOfferConfirmer, TRADE_OFFER_TIMEOUT_MS } from "@/game/rules/trade"
import { tradeOfferAcceptorGive } from "@/game/rules/trade-offer"
import { RESOURCES } from "@/game/types"
import { cn } from "@/lib/utils"

type OutgoingTradePanelProps = {
	publicState: GamePublicState
	userId: string
	sendAction: (action: GameAction) => void
}

function offerSummary(offer: Pick<TradeOffer, "offer" | "request" | "offerAny" | "requestAny">) {
	return (
		<span className="inline-flex flex-wrap items-center gap-1">
			{offer.offerAny ? (
				<MysteryCardIcon size={28} />
			) : (
				RESOURCES.filter(r => (offer.offer[r] ?? 0) > 0).map(r => (
					<ResourceIcon key={r} resource={r} count={offer.offer[r]} size={28} />
				))
			)}
			<span className="text-card-foreground/60">for</span>
			{offer.requestAny ? (
				<MysteryCardIcon size={28} />
			) : (
				RESOURCES.filter(r => (offer.request[r] ?? 0) > 0).map(r => (
					<ResourceIcon key={r} resource={r} count={offer.request[r]} size={28} />
				))
			)}
		</span>
	)
}

function acceptanceSummary(
	offer: Pick<TradeOffer, "acceptedBy" | "offerAny" | "acceptorGiveByPlayerId" | "request">,
	playerId: string,
) {
	if (!offer.acceptedBy.includes(playerId)) return null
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
	return <span className="text-xs text-emerald-700">Ready</span>
}

export function OutgoingTradePanel({ publicState, userId, sendAction }: OutgoingTradePanelProps) {
	const [now, setNow] = useState(() => Date.now())

	const managedOffers = publicState.activeTradeOffers.filter(o => tradeOfferConfirmer(o) === userId)

	const hasOffers = managedOffers.length > 0

	useEffect(() => {
		if (!hasOffers) return
		setNow(Date.now())
		const id = setInterval(() => setNow(Date.now()), 250)
		return () => clearInterval(id)
	}, [hasOffers])

	if (!hasOffers) return null

	return (
		<div className="flex max-h-48 shrink-0 flex-col gap-2 overflow-y-auto border-t border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-card-foreground">
			<p className="text-xs font-medium text-emerald-800">Your trade offers</p>
			{managedOffers.map(offer => {
				const expired = offer.expiresAt <= now
				const secondsLeft = Math.max(0, Math.ceil((offer.expiresAt - now) / 1000))
				const durationMs = Math.max(offer.expiresAt - offer.createdAt, TRADE_OFFER_TIMEOUT_MS)
				const timeProgress = Math.min(1, Math.max(0, (offer.expiresAt - now) / durationMs))
				const respondents = publicState.playerStates
					.map(p => p.userId)
					.filter(id => id !== offer.fromId)
				const acceptedIds = new Set(offer.acceptedBy)
				const declinedIds = new Set(offer.declinedBy)

				return (
					<div
						key={offer.id}
						className={cn(
							"space-y-2 rounded-lg border bg-card p-3",
							expired ? "border-amber-500/40 opacity-60" : "border-emerald-500/30",
						)}
					>
						<div className="space-y-1">
							<p
								className={cn(
									"text-sm font-medium",
									expired ? "text-amber-700" : secondsLeft <= 3 ? "text-amber-600" : undefined,
								)}
							>
								{offer.toId ? "Counter-offer" : "Open offer"} —{" "}
								{expired ? "Expired" : `${secondsLeft}s`}
							</p>
							<div className="h-1 overflow-hidden rounded-full bg-black/10">
								<div
									className={cn(
										"h-full rounded-full transition-[width] duration-300 ease-linear",
										expired ? "bg-amber-500/70" : "bg-emerald-500/80",
									)}
									style={{ width: `${expired ? 0 : timeProgress * 100}%` }}
								/>
							</div>
						</div>
						<div className="text-sm">{offerSummary(offer)}</div>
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
										className="flex flex-wrap items-center justify-between gap-2 rounded bg-black/5 px-2 py-1"
									>
										<span>
											<span className="font-medium">{name}</span>
											<span
												className={cn(
													"ml-2",
													declined && "text-red-600",
													accepted && "text-emerald-700",
													!declined && !accepted && "text-card-foreground/60",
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
						{offer.acceptedBy.length > 0 && !expired && (
							<div className="flex flex-wrap gap-2">
								{offer.acceptedBy.map(acceptorId => {
									const name =
										publicState.players.find(p => p.userId === acceptorId)?.displayName ?? "Player"
									return (
										<Button
											key={acceptorId}
											type="button"
											size="sm"
											onClick={() =>
												sendAction({
													type: "confirm_trade",
													offerId: offer.id,
													withPlayerId: acceptorId,
												})
											}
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
						{offer.acceptedBy.length === 0 && !expired && (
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
			})}
		</div>
	)
}
