import type { GamePublicState, GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"
import {
	hasAcceptedTrade,
	type TradeOffer,
	type TradeOfferConfirmerFields,
	type TradeOfferResponderFields,
} from "./trade-offer"

/** Initial bank stock per resource. */
export const INITIAL_BANK_STOCK_PER_RESOURCE = 19
/** Trade offer timeout ms. */
export const TRADE_OFFER_TIMEOUT_MS = 15_000
/** Rejection reason when give and receive share a resource type. */
export const TRADE_SELF_OVERLAP_REASON = "Cannot trade a resource for itself"

/** Port access. */
export type PortAccess = {
	special2: Set<Resource>
	generic3: boolean
}

/** Initial bank stock. */
export function initialBankStock(): ResourceHand {
	return Object.fromEntries(
		RESOURCES.map(r => [r, INITIAL_BANK_STOCK_PER_RESOURCE]),
	) as ResourceHand
}

/** Sum hand. */
export function sumHand(hand: Partial<ResourceHand>): number {
	return RESOURCES.reduce((n, r) => n + (hand[r] ?? 0), 0)
}

/** True when the same resource appears on both sides with a positive count. */
export function tradeSidesOverlap(a: Partial<ResourceHand>, b: Partial<ResourceHand>): boolean {
	return RESOURCES.some(r => (a[r] ?? 0) > 0 && (b[r] ?? 0) > 0)
}

/** True when concrete (non-mystery) player trade sides do not overlap. */
export function concretePlayerTradeSidesValid(
	give: Partial<ResourceHand>,
	receive: Partial<ResourceHand>,
	offerAny: boolean,
	requestAny: boolean,
): boolean {
	if (offerAny || requestAny) return true
	return !tradeSidesOverlap(give, receive)
}

/** Returns player port access. */
export function getPlayerPortAccess(
	state: Pick<GamePublicState, "board" | "buildings">,
	playerId: UserId,
): PortAccess {
	const boardPlayerId = userIdToPlayerId(playerId)
	const special2 = new Set<Resource>()
	let generic3 = false
	if (!state.board) return { special2, generic3 }

	for (const port of state.board.ports) {
		const onPort = port.intersectionIds.some(id =>
			state.buildings.some(b => b.intersectionId === id && b.playerId === boardPlayerId),
		)
		if (!onPort) continue
		if (port.type === "generic_3") generic3 = true
		if (port.type === "special_2" && port.resource) special2.add(port.resource)
	}
	return { special2, generic3 }
}

/** Returns resource bank rate. */
export function getResourceBankRate(access: PortAccess, resource: Resource): 2 | 3 | 4 {
	if (access.special2.has(resource)) return 2
	if (access.generic3) return 3
	return 4
}

/** Bank trade receive credits. */
export function bankTradeReceiveCredits(
	give: Partial<ResourceHand>,
	access: PortAccess,
): { ok: true; credits: number } | { ok: false; error: string } {
	let credits = 0
	for (const r of RESOURCES) {
		const g = give[r] ?? 0
		if (g <= 0) continue
		const rate = getResourceBankRate(access, r)
		if (g % rate !== 0) {
			return { ok: false, error: `Invalid bundle for ${r} at ${rate}:1` }
		}
		credits += g / rate
	}
	if (credits <= 0) return { ok: false, error: "Nothing to give" }
	return { ok: true, credits }
}

type ValidateBankResult = { ok: true; credits: number } | { ok: false; reason: string }

/** Validate bank trade. */
export function validateBankTrade(
	state: GameState,
	playerId: UserId,
	give: Partial<ResourceHand>,
	receive: Partial<ResourceHand>,
): ValidateBankResult {
	const giveTotal = sumHand(give)
	const receiveTotal = sumHand(receive)
	if (giveTotal <= 0 || receiveTotal <= 0) {
		return { ok: false, reason: "Give and receive must be non-empty" }
	}
	if (tradeSidesOverlap(give, receive)) {
		return { ok: false, reason: TRADE_SELF_OVERLAP_REASON }
	}

	const access = getPlayerPortAccess(state, playerId)
	const creditsResult = bankTradeReceiveCredits(give, access)
	if (!creditsResult.ok) return { ok: false, reason: creditsResult.error }
	if (creditsResult.credits !== receiveTotal) {
		return { ok: false, reason: "Trade ratio does not match receive amount" }
	}

	for (const r of RESOURCES) {
		const need = receive[r] ?? 0
		if (need > 0 && (state.bankStock[r] ?? 0) < need) {
			return { ok: false, reason: `Bank lacks ${r}` }
		}
	}

	return { ok: true, credits: creditsResult.credits }
}

/** Players who may respond to an offer (everyone except initiator). */
export function tradeOfferRespondents(
	state: { readonly playerStates: ReadonlyArray<{ readonly userId: UserId }> },
	offerFromId: UserId,
): UserId[] {
	return state.playerStates.map(p => p.userId).filter(id => id !== offerFromId)
}

/** All respondents declined. */
export function allRespondentsDeclined(
	_state: GameState,
	offer: Pick<TradeOffer, "fromId" | "declinedBy">,
): boolean {
	const respondents = tradeOfferRespondents(_state, offer.fromId)
	return respondents.every(id => offer.declinedBy.includes(id))
}

/** True when eligible trade responder. */
export function isEligibleTradeResponder(
	_state: GameState,
	offer: TradeOfferResponderFields,
	playerId: UserId,
): boolean {
	if (playerId === offer.fromId) return false
	if (offer.declinedBy.includes(playerId)) return false
	if (hasAcceptedTrade(offer, playerId)) return false
	if (offer.toId && offer.toId !== playerId) return false
	return true
}

/** Player who may finalize a trade after someone accepts. */
export function tradeOfferConfirmer(offer: TradeOfferConfirmerFields): UserId {
	return offer.toId ?? offer.fromId
}

/** True when confirm trade. */
export function canConfirmTrade(offer: TradeOfferConfirmerFields, playerId: UserId): boolean {
	return tradeOfferConfirmer(offer) === playerId
}

/** Offer creator or confirmer may cancel (withdraw) an offer. */
export function canCancelTrade(offer: TradeOfferConfirmerFields, playerId: UserId): boolean {
	return offer.fromId === playerId || canConfirmTrade(offer, playerId)
}

/** Min trade offer expiry. */
export function minTradeOfferExpiry(state: GameState): number | null {
	if (state.activeTradeOffers.length === 0) return null
	return Math.min(...state.activeTradeOffers.map(o => o.expiresAt))
}

/** Process expired trade offers. */
export function processExpiredTradeOffers(state: GameState, now: number): GameState {
	let next = state
	for (const offer of state.activeTradeOffers) {
		if (offer.expiresAt > now) continue
		const respondents = tradeOfferRespondents(next, offer.fromId)
		const declinedBy = [...offer.declinedBy]
		for (const id of respondents) {
			if (!declinedBy.includes(id)) declinedBy.push(id)
		}
		const updated = { ...offer, declinedBy }
		next = {
			...next,
			activeTradeOffers: next.activeTradeOffers.map(o => (o.id === offer.id ? updated : o)),
		}
	}
	return removeFullyDeclinedOffers(next)
}

/** Remove fully declined offers. */
export function removeFullyDeclinedOffers(state: GameState): GameState {
	return {
		...state,
		activeTradeOffers: state.activeTradeOffers.filter(o => !allRespondentsDeclined(state, o)),
	}
}

/** True when `playerId` has an active trade offer they created (awaiting responses or confirm). */
export function hasOutgoingTradeOffer(state: GameState, playerId: UserId): boolean {
	return state.activeTradeOffers.some(o => o.fromId === playerId)
}

/** Remove offers for player. */
export function removeOffersForPlayer(state: GameState, playerId: UserId): GameState {
	const removedIds = new Set(
		state.activeTradeOffers.filter(o => o.fromId === playerId).map(o => o.id),
	)
	return {
		...state,
		activeTradeOffers: state.activeTradeOffers.filter(
			o => o.fromId !== playerId && !(o.parentOfferId && removedIds.has(o.parentOfferId)),
		),
	}
}
