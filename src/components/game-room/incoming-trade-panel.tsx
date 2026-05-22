import type { GameAction, GamePublicState } from "@/game/protocol/messages"
import { useEffect, useState } from "react"
import { ResourceClickRow } from "@/components/game-room/resource-click-row"
import { MysteryCardIcon, ResourceIcon } from "@/components/game/icons"
import { Button } from "@/components/ui/button"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"
import { emptyHand } from "@/game/types"

type PublicTradeOffer = GamePublicState["activeTradeOffers"][number]

type IncomingTradePanelProps = {
	publicState: GamePublicState
	userId: string
	hand: ResourceHand
	sendAction: (action: GameAction) => void
	onCounter: (parentOfferId: string) => void
}

type TradeOfferCardProps = {
	offer: PublicTradeOffer
	fromName: string
	secondsLeft: number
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
}

function offerSummary(offer: PublicTradeOffer) {
	return (
		<span className="inline-flex flex-wrap items-center gap-1">
			{offer.offerAny ? (
				<MysteryCardIcon size={28} />
			) : (
				RESOURCES.filter(r => (offer.offer[r] ?? 0) > 0).map(r => (
					<ResourceIcon key={r} resource={r} count={offer.offer[r]} size={28} />
				))
			)}
			<span className="text-muted-foreground">for</span>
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
}: TradeOfferCardProps) {
	return (
		<div className="space-y-2 rounded-lg border border-white/20 bg-card p-3">
			<p className="text-sm font-medium">
				{fromName} — {secondsLeft}s
			</p>
			<div className="text-sm">{offerSummary(offer)}</div>
			{acceptingOpen && offer.offerAny && (
				<div className="rounded border border-dashed border-white/30 p-2">
					<p className="mb-2 text-xs text-muted-foreground">Choose what you give:</p>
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
			{!acceptingOpen && (
				<div className="flex flex-wrap gap-2">
					<Button type="button" size="sm" onClick={onAccept}>
						Accept
					</Button>
					<Button type="button" size="sm" variant="secondary" onClick={onDecline}>
						Decline
					</Button>
					<Button type="button" size="sm" variant="outline" onClick={onCounter}>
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
	const now = Date.now()
	const [openAcceptId, setOpenAcceptId] = useState<string | null>(null)
	const [acceptGive, setAcceptGive] = useState<ResourceHand>(() => emptyHand())
	const [, tick] = useState(0)

	useEffect(() => {
		const id = setInterval(() => tick(n => n + 1), 500)
		return () => clearInterval(id)
	}, [])

	const visible = publicState.activeTradeOffers.filter(
		o =>
			o.fromId !== userId &&
			!o.declinedBy.includes(userId) &&
			o.expiresAt > now &&
			(!o.toId || o.toId === userId),
	)

	if (visible.length === 0) return null

	return (
		<div className="flex max-h-48 shrink-0 flex-col gap-2 overflow-y-auto border-t border-white/10 bg-card/80 px-4 py-2">
			<p className="text-xs font-medium text-muted-foreground">Trade offers</p>
			{visible.map(offer => {
				const fromName =
					publicState.players.find(p => p.userId === offer.fromId)?.displayName ?? "Player"
				const secondsLeft = Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000))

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
						acceptingOpen={openAcceptId === offer.id}
						acceptGive={acceptGive}
						hand={hand}
						onAccept={handleAccept}
						onDecline={() => sendAction({ type: "reject_trade", offerId: offer.id })}
						onCounter={() => onCounter(offer.id)}
						onConfirmOpenAccept={handleConfirmOpenAccept}
						onCancelOpenAccept={handleCancelOpenAccept}
						onAddAcceptGive={handleAddAcceptGive}
						onPickAcceptGive={handlePickAcceptGive}
					/>
				)
			})}
		</div>
	)
}
