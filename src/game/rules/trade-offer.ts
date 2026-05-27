import type { ResourceHand } from "../types"

/**
 * A player-to-player trade proposal (or counter-offer) awaiting responses.
 * Resources are not moved until the {@link TradeOffer.confirmer | confirmer} runs `confirm_trade`.
 */
export type TradeOffer = {
	/** Stable id used in accept, reject, confirm, and cancel actions. */
	id: string
	/** Player who created this offer. */
	fromId: string
	/**
	 * When set, only this player may accept (targeted offers and counter-offers).
	 * When null, any other seated player may respond.
	 */
	toId: string | null
	/** Resources the offerer gives (ignored when {@link TradeOffer.offerAny} is true). */
	offer: Partial<ResourceHand>
	/** Resources the offerer wants in return (ignored when {@link TradeOffer.requestAny} is true). */
	request: Partial<ResourceHand>
	/** Offerer will give some resources of their choice at confirm time. */
	offerAny: boolean
	/** Offerer will accept some resources of their choice at confirm time. */
	requestAny: boolean
	/** Unix ms when the offer was created. */
	createdAt: number
	/** Unix ms when the offer expires if not completed. */
	expiresAt: number
	/** User ids who declined; removed once every respondent has declined. */
	declinedBy: string[]
	/** User ids who accepted and are waiting for the confirmer to finalize. */
	acceptedBy: string[]
	/**
	 * Resources each acceptor will pay when the trade completes.
	 * Required for {@link TradeOffer.offerAny}; otherwise mirrors {@link TradeOffer.request}.
	 */
	acceptorGiveByPlayerId: Record<string, Partial<ResourceHand>>
	/** When set, this offer is a counter to the parent open offer. */
	parentOfferId?: string
}

/** Subset of {@link TradeOffer} used to decide who may still accept. */
export type TradeOfferResponderFields = Pick<
	TradeOffer,
	"fromId" | "toId" | "declinedBy" | "acceptedBy"
>

/** Subset of {@link TradeOffer} used to decide who may confirm after accepts. */
export type TradeOfferConfirmerFields = Pick<TradeOffer, "fromId" | "toId">

export function tradeOfferAcceptorGive(
	offer: Pick<TradeOffer, "acceptorGiveByPlayerId" | "request">,
	playerId: string,
): Partial<ResourceHand> | undefined {
	return offer.acceptorGiveByPlayerId[playerId]
}

type LegacyTradeAcceptance = { playerId: string; give: Partial<ResourceHand> }

/** Migrates persisted offers from the pre-unification `{ playerId, give }[]` shape. */
export function normalizeTradeOfferAcceptFields(
	offer: Partial<TradeOffer> & {
		acceptedBy?: string[] | LegacyTradeAcceptance[]
	},
): Pick<TradeOffer, "acceptedBy" | "acceptorGiveByPlayerId"> {
	const raw = offer.acceptedBy ?? []
	if (raw.length === 0) {
		return {
			acceptedBy: [],
			acceptorGiveByPlayerId: offer.acceptorGiveByPlayerId ?? {},
		}
	}
	if (typeof raw[0] === "string") {
		return {
			acceptedBy: raw,
			acceptorGiveByPlayerId: offer.acceptorGiveByPlayerId ?? {},
		}
	}
	const legacy = raw as unknown as LegacyTradeAcceptance[]
	return {
		acceptedBy: legacy.map(a => a.playerId),
		acceptorGiveByPlayerId: {
			...offer.acceptorGiveByPlayerId,
			...Object.fromEntries(legacy.map(a => [a.playerId, a.give])),
		},
	}
}
