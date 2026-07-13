import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { TradeOfferId, UserId } from "@/shared/types/ids"
import type { Dispatch, SetStateAction } from "react"
import { ResourceClickRow } from "@/frontend/components/game-room/resource-click-row"
import { TradeOfferSummary } from "@/frontend/components/game-room/trade-offer-summary"
import { TradeOfferTimerBar } from "@/frontend/components/game-room/trade-offer-timer"
import { Button } from "@/frontend/components/ui/button"
import { ScrollArea } from "@/frontend/components/ui/scroll-area"
import { tradeOfferClockState } from "@/frontend/hooks/use-trade-offer-clock"
import { hasAcceptedTrade, type TradeOffer } from "@/shared/game/trading/trade-offer"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { emptyHand } from "@/shared/game/types"
import { cn } from "@/shared/lib/utils"

/** Incoming offers visible to the viewer (not sent by them, not declined, targeted correctly). */
export function listVisibleIncomingOffers(
	publicState: GamePublicState,
	userId: UserId,
): TradeOffer[] {
	return publicState.activeTradeOffers.filter(
		o => o.fromId !== userId && !o.declinedBy.includes(userId) && (!o.toId || o.toId === userId),
	)
}

type IncomingTradePanelProps = {
	publicState: GamePublicState
	userId: UserId
	hand: ResourceHand
	sendAction: (action: GameAction) => void
	onCounter: (parentOfferId: TradeOfferId) => void
	offerNow: number
	openAcceptId: string | null
	setOpenAcceptId: (id: string | null) => void
	acceptGive: ResourceHand
	setAcceptGive: Dispatch<SetStateAction<ResourceHand>>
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
		| "acceptorGiveByPlayerId"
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
				"game-chrome-surface space-y-2 rounded-xl p-3 text-game-chrome-foreground transition-opacity",
				expired && "opacity-60",
			)}
		>
			<div className="space-y-1">
				<p
					className={cn(
						"text-sm font-medium",
						expired || secondsLeft <= 3 ? "text-warning" : "text-game-chrome-foreground",
					)}
				>
					{fromName} — {expired ? "Expired" : `${secondsLeft}s`}
				</p>
				<TradeOfferTimerBar expired={expired} timeProgress={timeProgress} />
			</div>
			<div className="text-sm">
				<TradeOfferSummary offer={offer} />
			</div>
			{acceptingOpen && offer.offerAny && (
				<div className="rounded-lg border border-dashed border-border p-2">
					<p className="mb-2 text-xs text-muted-foreground">Choose what you give:</p>
					<ResourceClickRow
						counts={acceptGive}
						onResourceClick={onPickAcceptGive}
						emptyMessage="Click your hand resources below"
						variant="selected"
					/>
					<ResourceClickRow
						counts={
							Object.fromEntries(
								RESOURCES.map(r => [r, (hand[r] ?? 0) - (acceptGive[r] ?? 0)]),
							) as ResourceHand
						}
						onResourceClick={onAddAcceptGive}
						variant="hand"
					/>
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
				<p className="text-xs text-success">Accepted — waiting for them to confirm</p>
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

function IncomingTradeOfferCard({
	offer,
	publicState,
	hand,
	sendAction,
	onCounter,
	waiting,
	offerNow,
	openAcceptId,
	setOpenAcceptId,
	acceptGive,
	setAcceptGive,
}: {
	offer: TradeOffer
	publicState: GamePublicState
	hand: ResourceHand
	sendAction: (action: GameAction) => void
	onCounter: (parentOfferId: TradeOfferId) => void
	waiting: boolean
	offerNow: number
	openAcceptId: string | null
	setOpenAcceptId: (id: string | null) => void
	acceptGive: ResourceHand
	setAcceptGive: Dispatch<SetStateAction<ResourceHand>>
}) {
	const fromName = publicState.players.find(p => p.userId === offer.fromId)?.displayName ?? "Player"
	const { expired, secondsLeft, timeProgress } = tradeOfferClockState(offerNow, offer)

	function handleAccept() {
		if (offer.offerAny) {
			setOpenAcceptId(offer.id)
			setAcceptGive(emptyHand())
		} else {
			sendAction({ type: "accept_trade", offerId: offer.id })
		}
	}

	return (
		<TradeOfferCard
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
			onConfirmOpenAccept={() => {
				sendAction({
					type: "accept_trade",
					offerId: offer.id,
					give: acceptGive,
				})
				setOpenAcceptId(null)
				setAcceptGive(emptyHand())
			}}
			onCancelOpenAccept={() => {
				setOpenAcceptId(null)
				setAcceptGive(emptyHand())
			}}
			onAddAcceptGive={resource => {
				setAcceptGive(prev => {
					const cur = prev[resource] ?? 0
					const inHand = hand[resource] ?? 0
					if (cur >= inHand) return prev
					return { ...prev, [resource]: cur + 1 }
				})
			}}
			onPickAcceptGive={resource => {
				setAcceptGive(prev => {
					const cur = prev[resource] ?? 0
					if (cur > 0) return { ...prev, [resource]: cur - 1 }
					return prev
				})
			}}
			waitingForConfirmation={waiting}
		/>
	)
}

/** UI for incoming trade panel. */
export function IncomingTradePanel({
	publicState,
	userId,
	hand,
	sendAction,
	onCounter,
	offerNow,
	openAcceptId,
	setOpenAcceptId,
	acceptGive,
	setAcceptGive,
}: IncomingTradePanelProps) {
	const visible = listVisibleIncomingOffers(publicState, userId)

	const pendingOffers = visible.filter(o => !hasAcceptedTrade(o, userId))
	const waitingOffers = visible.filter(o => hasAcceptedTrade(o, userId))

	if (visible.length === 0) return null

	return (
		<ScrollArea className="max-h-48 shrink-0 px-1 py-1 text-game-panel-foreground">
			<div className="flex flex-col gap-2">
				<p className="text-xs font-medium text-game-panel-foreground/80">Trade offers</p>
				{pendingOffers.map(offer => (
					<IncomingTradeOfferCard
						key={offer.id}
						offer={offer}
						publicState={publicState}
						hand={hand}
						sendAction={sendAction}
						onCounter={onCounter}
						waiting={false}
						offerNow={offerNow}
						openAcceptId={openAcceptId}
						setOpenAcceptId={setOpenAcceptId}
						acceptGive={acceptGive}
						setAcceptGive={setAcceptGive}
					/>
				))}
				{waitingOffers.length > 0 && (
					<>
						<p className="text-xs text-muted-foreground">Awaiting confirmation</p>
						{waitingOffers.map(offer => (
							<IncomingTradeOfferCard
								key={offer.id}
								offer={offer}
								publicState={publicState}
								hand={hand}
								sendAction={sendAction}
								onCounter={onCounter}
								waiting
								offerNow={offerNow}
								openAcceptId={openAcceptId}
								setOpenAcceptId={setOpenAcceptId}
								acceptGive={acceptGive}
								setAcceptGive={setAcceptGive}
							/>
						))}
					</>
				)}
			</div>
		</ScrollArea>
	)
}
