import type { GameAction, GamePublicState } from "@/game/protocol/messages"
import type { TradeOffer } from "@/game/rules/trade-offer"
import { useEffect, useState } from "react"
import { ResourceClickRow } from "@/components/game-room/resource-click-row"
import { MysteryCardIcon, ResourceIcon } from "@/components/game/icons"
import { Button } from "@/components/ui/button"
import { TRADE_OFFER_TIMEOUT_MS } from "@/game/rules/trade"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"
import { emptyHand } from "@/game/types"
import { cn } from "@/lib/utils"

type IncomingTradePanelProps = {
	publicState: GamePublicState
	userId: string
	hand: ResourceHand
	sendAction: (action: GameAction) => void
	onCounter: (parentOfferId: string) => void
}

type TradeOfferCardProps = {
	offer: Pick<
		TradeOffer,
		| "id"
		| "offer"
		| "request"
		| "offerAny"
		| "requestAny"
		| "createdAt"
		| "expiresAt"
		| "acceptedBy"
	>
	fromName: string
	secondsLeft: number
	expired: boolean
	timeProgress: number
	acceptingOpen: boolean
	acceptGive: ResourceHand
	hand: ResourceHand
	onAccept: () => void
	onDecline: () => void
	onCounter: () => void
	onConfirmOpenAccept: () => void
	onCancelOpenAccept: () => void
	onPickAcceptGive: (resource: Resource) => void
	onAddAcceptGive: (resource: Resource) => void
	waitingForConfirmation?: boolean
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

function TradeOfferCard({
	offer,
	fromName,
	secondsLeft,
	expired,
	timeProgress,
	acceptingOpen,
	acceptGive,
	hand,
	onAccept,
	onDecline,
	onCounter,
	onConfirmOpenAccept,
	onCancelOpenAccept,
	onPickAcceptGive,
	onAddAcceptGive,
	waitingForConfirmation = false,
}: TradeOfferCardProps) {
	return (
		<div
			className={cn(
				"space-y-2 rounded-lg border bg-card p-3 text-card-foreground transition-opacity",
				expired ? "border-amber-500/40 opacity-60" : "border-white/20",
			)}
		>
			<div className="space-y-1">
				<p
					className={cn(
						"text-sm font-medium",
						expired ? "text-amber-700" : secondsLeft <= 3 ? "text-amber-600" : undefined,
					)}
				>
					{fromName} — {expired ? "Expired" : `${secondsLeft}s`}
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
			{acceptingOpen && offer.offerAny && (
				<div className="rounded border border-dashed border-black/15 p-2">
					<p className="mb-2 text-xs text-card-foreground/70">Choose what you give:</p>
					<ResourceClickRow
						counts={acceptGive}
						onResourceClick={onPickAcceptGive}
						emptyMessage="Click your hand resources below"
						variant="selected"
					/>
					<div className="mt-2 flex flex-wrap gap-1">
						{RESOURCES.filter(r => (hand[r] ?? 0) - (acceptGive[r] ?? 0) > 0).map(r => (
							<button
								key={r}
								type="button"
								className="rounded p-0.5 hover:bg-white/10"
								onClick={() => onAddAcceptGive(r)}
							>
								<ResourceIcon
									resource={r}
									count={(hand[r] ?? 0) - (acceptGive[r] ?? 0)}
									size={32}
								/>
							</button>
						))}
					</div>
					<div className="mt-2 flex gap-2">
						<Button type="button" size="sm" onClick={onConfirmOpenAccept}>
							Confirm
						</Button>
						<Button type="button" size="sm" variant="ghost" onClick={onCancelOpenAccept}>
							Cancel
						</Button>
					</div>
				</div>
			)}
			{waitingForConfirmation && !expired && (
				<p className="text-xs text-emerald-700">Accepted — waiting for them to confirm</p>
			)}
			{!acceptingOpen && !expired && !waitingForConfirmation && (
				<div className="flex flex-wrap gap-2">
					<Button type="button" size="sm" onClick={onAccept}>
						Accept
					</Button>
					<Button type="button" size="sm" variant="destructive" onClick={onDecline}>
						Decline
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="border-border bg-card text-card-foreground hover:bg-muted hover:text-foreground"
						onClick={onCounter}
					>
						Counter
					</Button>
				</div>
			)}
		</div>
	)
}

export function IncomingTradePanel({
	publicState,
	userId,
	hand,
	sendAction,
	onCounter,
}: IncomingTradePanelProps) {
	const [now, setNow] = useState(() => Date.now())
	const [openAcceptId, setOpenAcceptId] = useState<string | null>(null)
	const [acceptGive, setAcceptGive] = useState<ResourceHand>(() => emptyHand())

	const hasOffers = publicState.activeTradeOffers.some(
		o => o.fromId !== userId && !o.declinedBy.includes(userId) && (!o.toId || o.toId === userId),
	)

	useEffect(() => {
		if (!hasOffers) return
		setNow(Date.now())
		const id = setInterval(() => setNow(Date.now()), 250)
		return () => clearInterval(id)
	}, [hasOffers])

	const visible = publicState.activeTradeOffers.filter(
		o => o.fromId !== userId && !o.declinedBy.includes(userId) && (!o.toId || o.toId === userId),
	)

	const pendingOffers = visible.filter(o => !o.acceptedBy.includes(userId))
	const waitingOffers = visible.filter(o => o.acceptedBy.includes(userId))

	if (visible.length === 0) return null

	function renderOfferCard(offer: TradeOffer, waiting: boolean) {
		const fromName =
			publicState.players.find(p => p.userId === offer.fromId)?.displayName ?? "Player"
		const expired = offer.expiresAt <= now
		const secondsLeft = Math.max(0, Math.ceil((offer.expiresAt - now) / 1000))
		const durationMs = Math.max(offer.expiresAt - offer.createdAt, TRADE_OFFER_TIMEOUT_MS)
		const timeProgress = Math.min(1, Math.max(0, (offer.expiresAt - now) / durationMs))

		function handleAccept() {
			if (offer.offerAny) {
				setOpenAcceptId(offer.id)
				setAcceptGive(emptyHand())
			} else {
				sendAction({ type: "accept_trade", offerId: offer.id })
			}
		}

		function handleConfirmOpenAccept() {
			sendAction({
				type: "accept_trade",
				offerId: offer.id,
				give: acceptGive,
			})
			setOpenAcceptId(null)
			setAcceptGive(emptyHand())
		}

		function handleCancelOpenAccept() {
			setOpenAcceptId(null)
			setAcceptGive(emptyHand())
		}

		function handleAddAcceptGive(resource: Resource) {
			setAcceptGive(prev => {
				const cur = prev[resource] ?? 0
				const inHand = hand[resource] ?? 0
				if (cur >= inHand) return prev
				return { ...prev, [resource]: cur + 1 }
			})
		}

		function handlePickAcceptGive(resource: Resource) {
			setAcceptGive(prev => {
				const cur = prev[resource] ?? 0
				if (cur > 0) return { ...prev, [resource]: cur - 1 }
				return prev
			})
		}

		return (
			<TradeOfferCard
				key={offer.id}
				offer={offer}
				fromName={fromName}
				secondsLeft={secondsLeft}
				expired={expired}
				timeProgress={timeProgress}
				acceptingOpen={!waiting && openAcceptId === offer.id}
				acceptGive={acceptGive}
				hand={hand}
				onAccept={handleAccept}
				onDecline={() => sendAction({ type: "reject_trade", offerId: offer.id })}
				onCounter={() => onCounter(offer.id)}
				onConfirmOpenAccept={handleConfirmOpenAccept}
				onCancelOpenAccept={handleCancelOpenAccept}
				onAddAcceptGive={handleAddAcceptGive}
				onPickAcceptGive={handlePickAcceptGive}
				waitingForConfirmation={waiting}
			/>
		)
	}

	return (
		<div className="flex max-h-48 shrink-0 flex-col gap-2 overflow-y-auto border-t border-white/10 bg-card/95 px-4 py-2 text-card-foreground">
			<p className="text-xs font-medium text-card-foreground/70">Trade offers</p>
			{pendingOffers.map(offer => renderOfferCard(offer, false))}
			{waitingOffers.length > 0 && (
				<>
					<p className="text-xs text-card-foreground/60">Awaiting confirmation</p>
					{waitingOffers.map(offer => renderOfferCard(offer, true))}
				</>
			)}
		</div>
	)
}
