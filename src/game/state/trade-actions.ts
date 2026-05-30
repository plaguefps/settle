import type { AppError } from "@/errors"
import { Result } from "better-result"
import {
	insufficientResourcesError,
	invalidActionError,
	type InvalidActionError,
	notYourTurnError,
	wrongPhaseError,
} from "@/errors/game"
import {
	canCancelTrade,
	canConfirmTrade,
	isEligibleTradeResponder,
	removeFullyDeclinedOffers,
	sumHand,
	TRADE_OFFER_TIMEOUT_MS,
	validateBankTrade,
} from "../rules/trade"
import { hasAcceptedTrade, type TradeOffer } from "../rules/trade-offer"
import {
	addResources,
	hasResources,
	RESOURCES,
	subtractResources,
	type Resource,
	type ResourceHand,
} from "../types"
import { appendLog, toResourceRecord } from "./game-log"
import { withPostRollPlayingTurn } from "./playing-turn"
import { getCurrentPlayer, getPlayerState, type GameState } from "./types"

export type TradeExchange = {
	offererPays: Partial<ResourceHand>
	offererGets: Partial<ResourceHand>
	acceptorPays: Partial<ResourceHand>
	acceptorGets: Partial<ResourceHand>
}

function newTradeOffer(
	partial: Omit<
		TradeOffer,
		"id" | "createdAt" | "expiresAt" | "declinedBy" | "acceptorGiveByPlayerId" | "acceptedPlayerIds"
	>,
): TradeOffer {
	const now = Date.now()
	return {
		...partial,
		id: crypto.randomUUID(),
		createdAt: now,
		expiresAt: now + TRADE_OFFER_TIMEOUT_MS,
		declinedBy: [],
		acceptorGiveByPlayerId: {},
		acceptedPlayerIds: [],
		offerAny: partial.offerAny ?? false,
		requestAny: partial.requestAny ?? false,
	}
}

function validatePlayerTradeSides(
	offer: Record<Resource, number>,
	request: Record<Resource, number>,
	offerAny?: boolean,
	requestAny?: boolean,
): string | null {
	const oa = offerAny ?? false
	const ra = requestAny ?? false
	if (!oa && sumHand(offer) <= 0) return "Offer must include resources"
	if (!ra && sumHand(request) <= 0) return "Request must include resources"
	return null
}

/**
 * Sums per-resource counts from two partial hands into one partial hand.
 * Used when both `offerAny` and `requestAny` are set: the acceptor pays their
 * chosen give plus the offerer's chosen take at confirm time.
 */
function mergeResourceHands(
	a: Partial<ResourceHand>,
	b: Partial<ResourceHand>,
): Partial<ResourceHand> {
	const merged: Partial<ResourceHand> = { ...a }
	for (const r of RESOURCES) {
		const total = (merged[r] ?? 0) + (b[r] ?? 0)
		if (total > 0) merged[r] = total
	}
	return merged
}

/** Card count for offerAny/requestAny when the typed side is empty (uses opposite side or 1). */
export function wildcardResourceCount(
	offer: Pick<TradeOffer, "offer" | "request" | "offerAny" | "requestAny">,
	kind: "offer" | "request",
): number {
	const fixed = kind === "offer" ? offer.offer : offer.request
	const fixedSum = sumHand(fixed)
	if (fixedSum > 0) return fixedSum
	const opposite = kind === "offer" ? offer.request : offer.offer
	const oppositeSum = sumHand(opposite)
	if (oppositeSum > 0) return oppositeSum
	return 1
}

function wildcardQuantityMismatch(
	action: "accept_trade" | "confirm_trade",
	kind: "offer" | "request",
	expected: number,
): Result<never, InvalidActionError> {
	return Result.err(
		invalidActionError({
			action,
			reason:
				kind === "offer"
					? `Must give exactly ${expected} resource(s)`
					: `Must take exactly ${expected} resource(s)`,
			phase: "playing",
		}),
	)
}

/** Resolves who gives/gets what and validates both hands can pay at action time. */
export function resolveTradeExchange(
	offer: TradeOffer,
	offererHand: ResourceHand,
	acceptorHand: ResourceHand,
	acceptorGive: Partial<ResourceHand> | undefined,
	action: "accept_trade" | "confirm_trade",
	offererTake?: Partial<ResourceHand>,
): Result<TradeExchange, AppError> {
	if (offer.offerAny) {
		if (!acceptorGive || sumHand(acceptorGive) <= 0) {
			return Result.err(
				invalidActionError({
					action,
					reason: "Must specify resources to give",
					phase: "playing",
				}),
			)
		}
		const expectedGive = wildcardResourceCount(offer, "offer")
		if (sumHand(acceptorGive) !== expectedGive) {
			return wildcardQuantityMismatch(action, "offer", expectedGive)
		}
		if (!hasResources(acceptorHand, acceptorGive)) {
			return Result.err(insufficientResourcesError(acceptorGive, acceptorHand))
		}
	} else if (!hasResources(offererHand, offer.offer)) {
		return Result.err(insufficientResourcesError(offer.offer, offererHand))
	}

	if (offer.requestAny) {
		if (action === "accept_trade") {
			return Result.ok({
				offererPays: offer.offerAny ? offer.request : offer.offer,
				offererGets: offer.offerAny ? acceptorGive! : {},
				acceptorPays: offer.offerAny ? acceptorGive! : {},
				acceptorGets: offer.offer,
			})
		}
		if (!offererTake || sumHand(offererTake) <= 0) {
			return Result.err(
				invalidActionError({
					action,
					reason: "Must specify resources to take",
					phase: "playing",
				}),
			)
		}
		const expectedTake = wildcardResourceCount(offer, "request")
		if (sumHand(offererTake) !== expectedTake) {
			return wildcardQuantityMismatch(action, "request", expectedTake)
		}
		if (!hasResources(acceptorHand, offererTake)) {
			return Result.err(insufficientResourcesError(offererTake, acceptorHand))
		}
	}

	const requestSide =
		offer.requestAny && action === "confirm_trade"
			? offererTake!
			: offer.offerAny
				? acceptorGive!
				: offer.request

	const acceptorPays =
		offer.offerAny && offer.requestAny
			? mergeResourceHands(acceptorGive!, requestSide)
			: requestSide

	if (!offer.requestAny || action === "confirm_trade") {
		if (!hasResources(acceptorHand, acceptorPays)) {
			return Result.err(insufficientResourcesError(acceptorPays, acceptorHand))
		}
	}

	const offererPays = offer.offerAny ? offer.request : offer.offer
	const offererGets =
		offer.offerAny && offer.requestAny
			? mergeResourceHands(acceptorGive!, requestSide)
			: requestSide

	return Result.ok({
		offererPays,
		offererGets,
		acceptorPays,
		acceptorGets: offer.offer,
	})
}

function applyTradeExchange(
	state: GameState,
	offer: TradeOffer,
	acceptorId: string,
	exchange: TradeExchange,
): GameState {
	const playerStates = state.playerStates.map(p => {
		if (p.userId === offer.fromId) {
			let hand = subtractResources(p.hand, exchange.offererPays)
			hand = addResources(hand, exchange.offererGets)
			return { ...p, hand }
		}
		if (p.userId === acceptorId) {
			let hand = subtractResources(p.hand, exchange.acceptorPays)
			hand = addResources(hand, exchange.acceptorGets)
			return { ...p, hand }
		}
		return p
	})

	const removedIds = new Set([offer.id])
	for (const o of state.activeTradeOffers) {
		if (o.parentOfferId === offer.id) removedIds.add(o.id)
	}

	let next: GameState = {
		...state,
		playerStates,
		activeTradeOffers: state.activeTradeOffers.filter(o => !removedIds.has(o.id)),
	}
	next = appendLog(next, {
		kind: "accepted_trade",
		fromUserId: offer.fromId,
		toUserId: acceptorId,
		gave: toResourceRecord(exchange.offererPays),
		took: toResourceRecord(exchange.acceptorPays),
		offerAny: offer.offerAny || undefined,
		requestAny: offer.requestAny || undefined,
	})
	return next
}

export function handleBankTrade(
	state: GameState,
	playerId: string,
	give: Record<string, number>,
	receive: Record<string, number>,
): Result<GameState, AppError> {
	return withPostRollPlayingTurn(state, playerId, "bank_trade", ({ state, ps }) => {
		if (!hasResources(ps.hand, give)) {
			return Result.err(insufficientResourcesError(give, ps.hand))
		}
		const validation = validateBankTrade(state, playerId, give, receive)
		if (!validation.ok) {
			return Result.err(
				invalidActionError({
					action: "bank_trade",
					reason: validation.reason,
					phase: state.phase,
				}),
			)
		}

		const bankStock = { ...state.bankStock }
		for (const r of RESOURCES) {
			const out = receive[r] ?? 0
			const in_ = give[r] ?? 0
			if (out > 0) bankStock[r] -= out
			if (in_ > 0) bankStock[r] += in_
		}

		const playerStates = state.playerStates.map(p => {
			if (p.userId !== playerId) return p
			let hand = subtractResources(p.hand, give)
			hand = addResources(hand, receive)
			return { ...p, hand }
		})

		let next: GameState = { ...state, playerStates, bankStock }
		next = appendLog(next, {
			kind: "bank_traded",
			userId: playerId,
			gave: toResourceRecord(give),
			took: toResourceRecord(receive),
		})
		return Result.ok(next)
	})
}

export function handleOfferTrade(
	state: GameState,
	playerId: string,
	offer: Record<string, number>,
	request: Record<string, number>,
	offerAny?: boolean,
	requestAny?: boolean,
	targetId?: string,
): Result<GameState, AppError> {
	return withPostRollPlayingTurn(state, playerId, "offer_trade", ({ state, ps }) => {
		const sideErr = validatePlayerTradeSides(offer, request, offerAny, requestAny)
		if (sideErr) {
			return Result.err(
				invalidActionError({
					action: "offer_trade",
					reason: sideErr,
					phase: state.phase,
				}),
			)
		}
		if (!(offerAny ?? false) && !hasResources(ps.hand, offer)) {
			return Result.err(insufficientResourcesError(offer, ps.hand))
		}

		const tradeOffer = newTradeOffer({
			fromId: playerId,
			toId: targetId ?? null,
			offer,
			request,
			offerAny: offerAny ?? false,
			requestAny: requestAny ?? false,
		})

		const withoutMine = state.activeTradeOffers.filter(o => o.fromId !== playerId)
		let next: GameState = {
			...state,
			activeTradeOffers: [...withoutMine, tradeOffer],
		}
		next = appendLog(next, {
			kind: "offered_trade",
			userId: playerId,
			offer: toResourceRecord(offer),
			request: toResourceRecord(request),
			offerAny: offerAny || undefined,
			requestAny: requestAny || undefined,
		})
		return Result.ok(next)
	})
}

export function handleCounterTrade(
	state: GameState,
	playerId: string,
	parentOfferId: string,
	offer: Record<string, number>,
	request: Record<string, number>,
	offerAny?: boolean,
	requestAny?: boolean,
): Result<GameState, AppError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const current = getCurrentPlayer(state)
	if (current?.userId === playerId) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: "Use offer_trade on your turn",
				phase: state.phase,
			}),
		)
	}
	const parent = state.activeTradeOffers.find(o => o.id === parentOfferId)
	if (!parent || parent.fromId !== current?.userId) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: "Invalid parent offer",
				phase: state.phase,
			}),
		)
	}
	if (!isEligibleTradeResponder(state, parent, playerId)) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: "Cannot counter this offer",
				phase: state.phase,
			}),
		)
	}

	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	const sideErr = validatePlayerTradeSides(offer, request, offerAny, requestAny)
	if (sideErr) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: sideErr,
				phase: state.phase,
			}),
		)
	}
	if (!(offerAny ?? false) && !hasResources(ps.hand, offer)) {
		return Result.err(insufficientResourcesError(offer, ps.hand))
	}

	const tradeOffer = newTradeOffer({
		fromId: playerId,
		toId: parent.fromId,
		offer,
		request,
		offerAny: offerAny ?? false,
		requestAny: requestAny ?? false,
		parentOfferId,
	})

	let next: GameState = {
		...state,
		activeTradeOffers: [...state.activeTradeOffers, tradeOffer],
	}
	next = appendLog(next, {
		kind: "offered_trade",
		userId: playerId,
		offer: toResourceRecord(offer),
		request: toResourceRecord(request),
		offerAny: offerAny || undefined,
		requestAny: requestAny || undefined,
	})
	return Result.ok(next)
}

export function handleAcceptTrade(
	state: GameState,
	playerId: string,
	offerId: string,
	acceptorGive?: Record<string, number>,
): Result<GameState, AppError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer) {
		return Result.err(
			invalidActionError({
				action: "accept_trade",
				reason: "Offer not found",
				phase: state.phase,
			}),
		)
	}
	if (!isEligibleTradeResponder(state, offer, playerId)) {
		return Result.err(
			invalidActionError({
				action: "accept_trade",
				reason: "Cannot accept this offer",
				phase: state.phase,
			}),
		)
	}

	const offerer = getPlayerState(state, offer.fromId)
	const acceptor = getPlayerState(state, playerId)
	if (!offerer || !acceptor) {
		return Result.err(
			invalidActionError({
				action: "accept_trade",
				reason: "Player not found",
				phase: state.phase,
			}),
		)
	}

	const resolved = resolveTradeExchange(
		offer,
		offerer.hand,
		acceptor.hand,
		acceptorGive,
		"accept_trade",
	)
	if (Result.isError(resolved)) return Result.err(resolved.error)

	const acceptorGiveByPlayerId: TradeOffer["acceptorGiveByPlayerId"] = {
		...offer.acceptorGiveByPlayerId,
		[playerId]: resolved.value.acceptorPays,
	}
	const acceptedPlayerIds = offer.acceptedPlayerIds.includes(playerId)
		? offer.acceptedPlayerIds
		: [...offer.acceptedPlayerIds, playerId]

	return Result.ok({
		...state,
		activeTradeOffers: state.activeTradeOffers.map(o =>
			o.id === offerId ? { ...o, acceptorGiveByPlayerId, acceptedPlayerIds } : o,
		),
	})
}

export function handleConfirmTrade(
	state: GameState,
	playerId: string,
	offerId: string,
	withPlayerId: string,
	offererTake?: Record<string, number>,
): Result<GameState, AppError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Offer not found",
				phase: state.phase,
			}),
		)
	}
	if (!canConfirmTrade(offer, playerId)) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Cannot confirm this offer",
				phase: state.phase,
			}),
		)
	}

	if (!hasAcceptedTrade(offer, withPlayerId)) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Player has not accepted",
				phase: state.phase,
			}),
		)
	}

	const storedGive = offer.acceptorGiveByPlayerId[withPlayerId]

	const offerer = getPlayerState(state, offer.fromId)
	const acceptor = getPlayerState(state, withPlayerId)
	if (!offerer || !acceptor) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Player not found",
				phase: state.phase,
			}),
		)
	}

	const resolved = resolveTradeExchange(
		offer,
		offerer.hand,
		acceptor.hand,
		storedGive,
		"confirm_trade",
		offererTake,
	)
	if (Result.isError(resolved)) return Result.err(resolved.error)

	return Result.ok(applyTradeExchange(state, offer, withPlayerId, resolved.value))
}

export function handleRejectTrade(
	state: GameState,
	playerId: string,
	offerId: string,
): Result<GameState, InvalidActionError> {
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer) {
		return Result.err(
			invalidActionError({
				action: "reject_trade",
				reason: "Offer not found",
				phase: state.phase,
			}),
		)
	}
	if (!isEligibleTradeResponder(state, offer, playerId)) {
		return Result.err(
			invalidActionError({
				action: "reject_trade",
				reason: "Cannot reject this offer",
				phase: state.phase,
			}),
		)
	}
	const declinedBy = offer.declinedBy.includes(playerId)
		? offer.declinedBy
		: [...offer.declinedBy, playerId]
	const { [playerId]: _removed, ...acceptorGiveByPlayerId } = offer.acceptorGiveByPlayerId
	const acceptedPlayerIds = offer.acceptedPlayerIds.filter(id => id !== playerId)
	let next: GameState = {
		...state,
		activeTradeOffers: state.activeTradeOffers.map(o =>
			o.id === offerId ? { ...o, declinedBy, acceptorGiveByPlayerId, acceptedPlayerIds } : o,
		),
	}
	next = removeFullyDeclinedOffers(next)
	return Result.ok(next)
}

export function handleCancelTrade(
	state: GameState,
	playerId: string,
	offerId: string,
): Result<GameState, InvalidActionError> {
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer || !canCancelTrade(offer, playerId)) {
		return Result.err(
			invalidActionError({
				action: "cancel_trade",
				reason: "Cannot cancel this offer",
				phase: state.phase,
			}),
		)
	}
	const removedIds = new Set([offerId])
	if (offer.fromId === playerId) {
		for (const o of state.activeTradeOffers) {
			if (o.parentOfferId === offerId) removedIds.add(o.id)
		}
	}
	return Result.ok({
		...state,
		activeTradeOffers: state.activeTradeOffers.filter(o => !removedIds.has(o.id)),
	})
}
