import type { TradeOffer } from "@/shared/game/protocol/state/trading"
import type { ResourceHand } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"
import { asUserId } from "@/shared/types/ids"

export type { TradeOffer } from "@/shared/game/protocol/state/trading"
export { TradeOfferSchema } from "@/shared/game/protocol/state/trading"

/** Subset used to decide who may respond to an offer. */
export type TradeOfferResponderFields = Pick<
	TradeOffer,
	"fromId" | "toId" | "declinedBy" | "acceptorGiveByPlayerId"
>

/** Subset used to decide who may confirm after accepts. */
export type TradeOfferConfirmerFields = Pick<TradeOffer, "fromId" | "toId">

/** Acceptors in first-come-first-served order (still recorded in acceptorGiveByPlayerId). */
export function tradeOfferAcceptedIds(
	offer: Pick<TradeOffer, "acceptedPlayerIds" | "acceptorGiveByPlayerId">,
): UserId[] {
	const ordered = offer.acceptedPlayerIds ?? []
	if (ordered.length > 0) {
		return ordered.filter(id => id in offer.acceptorGiveByPlayerId)
	}
	return Object.keys(offer.acceptorGiveByPlayerId).map(asUserId)
}

/** First player to accept who is still on the offer (FCFS for confirm_trade). */
export function tradeOfferFirstAcceptor(
	offer: Pick<TradeOffer, "acceptedPlayerIds" | "acceptorGiveByPlayerId">,
): UserId | null {
	const ids = tradeOfferAcceptedIds(offer)
	return ids[0] ?? null
}

/** True when the player has accepted this trade. */
export function hasAcceptedTrade(
	offer: Pick<TradeOffer, "acceptorGiveByPlayerId">,
	playerId: UserId,
): boolean {
	return playerId in offer.acceptorGiveByPlayerId
}

/** Resources the acceptor committed to give. */
export function tradeOfferAcceptorGive(
	offer: Pick<TradeOffer, "acceptorGiveByPlayerId" | "request">,
	playerId: UserId,
): Partial<ResourceHand> | undefined {
	return offer.acceptorGiveByPlayerId[playerId]
}
