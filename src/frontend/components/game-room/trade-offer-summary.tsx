import type { TradeOffer } from "@/shared/game/trading/trade-offer"
import { MysteryCardIcon, ResourceIcon } from "@/frontend/components/game/icons"
import { RESOURCES } from "@/shared/game/types"

type TradeOfferSummaryProps = {
	offer: Pick<TradeOffer, "offer" | "request" | "offerAny" | "requestAny">
	iconSize?: number
}

/** UI for trade offer summary. */
export function TradeOfferSummary({ offer, iconSize = 28 }: TradeOfferSummaryProps) {
	return (
		<span className="inline-flex flex-wrap items-center gap-1">
			{offer.offerAny ? (
				<MysteryCardIcon size={iconSize} />
			) : (
				RESOURCES.filter(r => (offer.offer[r] ?? 0) > 0).map(r => (
					<ResourceIcon key={r} resource={r} count={offer.offer[r]} size={iconSize} />
				))
			)}
			<span className="text-card-foreground/60">for</span>
			{offer.requestAny ? (
				<MysteryCardIcon size={iconSize} />
			) : (
				RESOURCES.filter(r => (offer.request[r] ?? 0) > 0).map(r => (
					<ResourceIcon key={r} resource={r} count={offer.request[r]} size={iconSize} />
				))
			)}
		</span>
	)
}
