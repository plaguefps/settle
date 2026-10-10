import type { TradeOffer } from "@/shared/game/protocol/state/trading"
import type { ResourceHand } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"

export type { TradeOffer } from "@/shared/game/protocol/state/trading"
export { TradeOfferSchema } from "@/shared/game/protocol/state/trading"

export type TradeOfferResponderFields = Pick<
	TradeOffer,
	"fromId" | "toId" | "declinedBy" | "acceptorGiveByPlayerId"
>

export type TradeOfferConfirmerFields = Pick<TradeOffer, "fromId" | "toId">

export function tradeOfferAcceptedIds(
	offer: Pick<TradeOffer, "acceptedPlayerIds" | "acceptorGiveByPlayerId">,
): UserId[] {
	const ordered = offer.acceptedPlayerIds ?? []
	if (ordered.length > 0) {
		return ordered.filter(id => id in offer.acceptorGiveByPlayerId)
	}
	return Object.keys(offer.acceptorGiveByPlayerId) as UserId[]
}

export function tradeOfferFirstAcceptor(
	offer: Pick<TradeOffer, "acceptedPlayerIds" | "acceptorGiveByPlayerId">,
): UserId | null {
	const ids = tradeOfferAcceptedIds(offer)
	return ids[0] ?? null
}

export function hasAcceptedTrade(
	offer: Pick<TradeOffer, "acceptorGiveByPlayerId">,
	playerId: UserId,
): boolean {
	return playerId in offer.acceptorGiveByPlayerId
}

export function tradeOfferAcceptorGive(
	offer: Pick<TradeOffer, "acceptorGiveByPlayerId" | "request">,
	playerId: UserId,
): Partial<ResourceHand> | undefined {
	return offer.acceptorGiveByPlayerId[playerId]
}
