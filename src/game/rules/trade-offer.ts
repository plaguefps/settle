import type { ResourceHand } from "@/game/types"
import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/errors/game"

/** Validates trade offers on the wire and in persisted game snapshots. */
export const TradeOfferSchema = S.Struct({
	id: S.String.annotate({
		description: "Stable id used in accept, reject, confirm, and cancel actions.",
	}),
	fromId: S.String.annotate({ description: "Player who created this offer." }),
	toId: S.NullOr(S.String).annotate({
		description:
			"When set, only this player may accept (targeted offers and counter-offers). When null, any other seated player may respond.",
	}),
	offer: PartialResourceHandSchema.annotate({
		description: "Resources the offerer gives (ignored when offerAny is true).",
	}),
	request: PartialResourceHandSchema.annotate({
		description: "Resources the offerer wants in return (ignored when requestAny is true).",
	}),
	offerAny: S.Boolean.annotate({
		description: "Offerer will give some resources of their choice at confirm time.",
	}),
	requestAny: S.Boolean.annotate({
		description: "Offerer will accept some resources of their choice at confirm time.",
	}),
	createdAt: S.Int.annotate({ description: "Unix ms when the offer was created." }),
	expiresAt: S.Int.annotate({ description: "Unix ms when the offer expires if not completed." }),
	declinedBy: S.Array(S.String).annotate({
		description: "User ids who declined; removed once every respondent has declined.",
	}),
	acceptorGiveByPlayerId: S.Record(S.String, PartialResourceHandSchema).annotate({
		description:
			"Resources each acceptor will pay when the trade completes. Keys are acceptor user ids.",
	}),
	acceptedPlayerIds: S.Array(S.String).annotate({
		description: "Accept order (first entry is first-come-first-served for confirm_trade).",
	}),
	parentOfferId: S.optionalKey(S.String).annotate({
		description: "When set, this offer is a counter to the parent open offer.",
	}),
})

/**
 * A player-to-player trade proposal (or counter-offer) awaiting responses.
 * Resources are not moved until the confirmer runs `confirm_trade`.
 */
export type TradeOffer = typeof TradeOfferSchema.Type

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
): string[] {
	const ordered = offer.acceptedPlayerIds ?? []
	if (ordered.length > 0) {
		return ordered.filter(id => id in offer.acceptorGiveByPlayerId)
	}
	return Object.keys(offer.acceptorGiveByPlayerId)
}

/** First player to accept who is still on the offer (FCFS for confirm_trade). */
export function tradeOfferFirstAcceptor(
	offer: Pick<TradeOffer, "acceptedPlayerIds" | "acceptorGiveByPlayerId">,
): string | null {
	const ids = tradeOfferAcceptedIds(offer)
	return ids[0] ?? null
}

/** True when the player has accepted this trade. */
export function hasAcceptedTrade(
	offer: Pick<TradeOffer, "acceptorGiveByPlayerId">,
	playerId: string,
): boolean {
	return playerId in offer.acceptorGiveByPlayerId
}

/** Resources the acceptor committed to give. */
export function tradeOfferAcceptorGive(
	offer: Pick<TradeOffer, "acceptorGiveByPlayerId" | "request">,
	playerId: string,
): Partial<ResourceHand> | undefined {
	return offer.acceptorGiveByPlayerId[playerId]
}
