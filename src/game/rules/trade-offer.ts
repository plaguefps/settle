import type { ResourceHand } from "@/game/types"
import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/errors/game"
import { UserId } from "@/errors/lobby"

const TradeOfferId = S.String.pipe(S.brand("TradeOfferId"))
export type TradeOfferId = typeof TradeOfferId.Type

/** Validates trade offers on the wire and in persisted game snapshots. */
export const TradeOfferSchema = S.Struct({
	id: TradeOfferId.annotate({
		description: "Stable id used in accept, reject, confirm, and cancel actions.",
	}),
	parentOfferId: S.optionalKey(TradeOfferId).annotate({
		description: "Id of the parent offer, if this is a counter-offer.",
	}),
	offerer: UserId.annotate({ description: "Player who created this offer." }),
	receiver: S.NullOr(UserId).annotate({
		description:
			"Only set during counter-offers for a targeted trade. Otherwise, all players are receivers.",
	}),
	offer: PartialResourceHandSchema.annotate({ description: "Resources the offerer gives." }),
	request: PartialResourceHandSchema.annotate({
		description: "Resources the offerer wants in return.",
	}),
	createdAt: S.Int.annotate({ description: "Unix ms when the offer was created." }),
	expiresAt: S.Int.annotate({ description: "Unix ms when the offer expires if not completed." }),
	declinedBy: S.Array(UserId).annotate({ description: "User ids who declined this offer." }),
	acceptedBy: S.Array(UserId).annotate({ description: "User ids who accepted this offer." }),
})

/**
 * A player-to-player trade proposal (or counter-offer) awaiting responses.
 * Resources are not moved until the confirmer runs `confirm_trade`.
 */
export type TradeOffer = typeof TradeOfferSchema.Type

/** First player to accept who is still on the offer (FCFS for confirm_trade). */
export function tradeOfferFirstAcceptor(offer: Pick<TradeOffer, "acceptedBy">): UserId | undefined {
	return offer.acceptedBy.at(0)
}

/** True when accepted trade. */
export function hasAcceptedTrade(offer: Pick<TradeOffer, "acceptedBy">, playerId: UserId): boolean {
	return offer.acceptedBy.includes(playerId)
}

/** Trade offer acceptor give. */
export function tradeOfferAcceptorGive(
	offer: Pick<TradeOffer, "acceptedBy" | "request">,
	playerId: UserId,
): Partial<ResourceHand> | null {
	if (offer.acceptedBy.includes(playerId)) return offer.request
	return null
}
