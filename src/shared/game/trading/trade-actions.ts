import type { GameState } from "@/shared/game/protocol/state/game"
import type { TradeOfferId, UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import {
	InsufficientResourcesError,
	InvalidActionError,
	NotYourTurnError,
	WrongPhaseError,
} from "@/shared/errors/game"
import { appendLog, toResourceRecord } from "@/shared/game/core/game-log"
import { withPostRollPlayingTurn } from "@/shared/game/core/playing-turn"
import { getCurrentPlayer, getPlayerState } from "@/shared/game/core/state-types"
import {
	canCancelTrade,
	canConfirmTrade,
	isEligibleTradeResponder,
	removeFullyDeclinedOffers,
	sumHand,
	TRADE_OFFER_TIMEOUT_MS,
	TRADE_SELF_OVERLAP_REASON,
	tradeSidesOverlap,
	validateBankTrade,
} from "@/shared/game/trading/trade"
import {
	hasAcceptedTrade,
	TradeOfferSchema,
	type TradeOffer,
} from "@/shared/game/trading/trade-offer"
import {
	addResources,
	hasResources,
	RESOURCES,
	subtractResources,
	type Resource,
	type ResourceHand,
} from "@/shared/game/types"
import { createTradeOfferId, userIdToPlayerId } from "@/shared/types/ids"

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
	return TradeOfferSchema.make({
		...partial,
		id: createTradeOfferId(),
		createdAt: now,
		expiresAt: now + TRADE_OFFER_TIMEOUT_MS,
		declinedBy: [],
		acceptorGiveByPlayerId: {},
		acceptedPlayerIds: [],
		offerAny: partial.offerAny ?? false,
		requestAny: partial.requestAny ?? false,
	})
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
	if (!oa && !ra && tradeSidesOverlap(offer, request)) {
		return TRADE_SELF_OVERLAP_REASON
	}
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

function assertTradeExchangeNoOverlap(
	exchange: TradeExchange,
	action: "accept_trade" | "confirm_trade",
) {
	if (
		tradeSidesOverlap(exchange.offererPays, exchange.offererGets) ||
		tradeSidesOverlap(exchange.acceptorPays, exchange.acceptorGets)
	) {
		return Effect.fail(
			new InvalidActionError({
				action,
				reason: TRADE_SELF_OVERLAP_REASON,
				phase: "playing",
			}),
		)
	}
	return Effect.void
}

/** Resolves who gives/gets what and validates both hands can pay at action time. */
export function resolveTradeExchange(
	offer: TradeOffer,
	offererHand: ResourceHand,
	acceptorHand: ResourceHand,
	acceptorGive: Partial<ResourceHand> | undefined,
	action: "accept_trade" | "confirm_trade",
	offererTake?: Partial<ResourceHand>,
) {
	return Effect.gen(function* () {
		if (offer.offerAny) {
			if (!acceptorGive || sumHand(acceptorGive) <= 0) {
				return yield* new InvalidActionError({
					action,
					reason: "Must specify resources to give",
					phase: "playing",
				})
			}
			if (!hasResources(acceptorHand, acceptorGive)) {
				return yield* new InsufficientResourcesError({ needed: acceptorGive, have: acceptorHand })
			}
		} else if (!hasResources(offererHand, offer.offer)) {
			return yield* new InsufficientResourcesError({ needed: offer.offer, have: offererHand })
		}

		if (offer.requestAny) {
			if (action === "accept_trade") {
				const exchange = {
					offererPays: offer.offerAny ? offer.request : offer.offer,
					offererGets: offer.offerAny ? acceptorGive! : {},
					acceptorPays: offer.offerAny ? acceptorGive! : {},
					acceptorGets: offer.offer,
				}
				yield* assertTradeExchangeNoOverlap(exchange, action)
				return exchange
			}
			if (!offererTake || sumHand(offererTake) <= 0) {
				return yield* new InvalidActionError({
					action,
					reason: "Must specify resources to take",
					phase: "playing",
				})
			}
			if (!hasResources(acceptorHand, offererTake)) {
				return yield* new InsufficientResourcesError({ needed: offererTake, have: acceptorHand })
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
				return yield* new InsufficientResourcesError({ needed: acceptorPays, have: acceptorHand })
			}
		}

		const offererPays = offer.offerAny ? offer.request : offer.offer
		const offererGets =
			offer.offerAny && offer.requestAny
				? mergeResourceHands(acceptorGive!, requestSide)
				: requestSide
		const exchange = {
			offererPays,
			offererGets,
			acceptorPays,
			acceptorGets: offer.offer,
		}

		yield* assertTradeExchangeNoOverlap(exchange, action)
		return exchange
	})
}

function applyTradeExchange(
	state: GameState,
	offer: TradeOffer,
	acceptorId: UserId,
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
		offerAny: offer.offerAny,
		requestAny: offer.requestAny,
	})
	return next
}

/** Applies the `bank trade` action to game state. */
export function handleBankTrade(
	state: GameState,
	playerId: UserId,
	give: Record<string, number>,
	receive: Record<string, number>,
) {
	return withPostRollPlayingTurn(state, playerId, "bank_trade", ({ state, ps }) =>
		Effect.gen(function* () {
			if (!hasResources(ps.hand, give)) {
				return yield* new InsufficientResourcesError({ needed: give, have: ps.hand })
			}
			const validation = validateBankTrade(state, playerId, give, receive)
			if (!validation.ok) {
				return yield* new InvalidActionError({
					action: "bank_trade",
					reason: validation.reason,
					phase: state.phase,
				})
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
			return next
		}),
	)
}

/** Applies the `offer trade` action to game state. */
export function handleOfferTrade(
	state: GameState,
	playerId: UserId,
	offer: Record<string, number>,
	request: Record<string, number>,
	offerAny?: boolean,
	requestAny?: boolean,
	targetId?: UserId,
) {
	return withPostRollPlayingTurn(state, playerId, "offer_trade", ({ state, ps }) =>
		Effect.gen(function* () {
			const sideErr = validatePlayerTradeSides(offer, request, offerAny, requestAny)
			if (sideErr) {
				return yield* new InvalidActionError({
					action: "offer_trade",
					reason: sideErr,
					phase: state.phase,
				})
			}
			if (!(offerAny ?? false) && !hasResources(ps.hand, offer)) {
				return yield* new InsufficientResourcesError({ needed: offer, have: ps.hand })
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
				activeTradeOffers: [...withoutMine, tradeOffer as GameState["activeTradeOffers"][number]],
			}
			next = appendLog(next, {
				kind: "offered_trade",
				userId: playerId,
				offer: toResourceRecord(offer),
				request: toResourceRecord(request),
				offerAny: offerAny ?? false,
				requestAny: requestAny ?? false,
			})
			return next
		}),
	)
}

/** Applies the `counter trade` action to game state. */
export function handleCounterTrade(
	state: GameState,
	playerId: UserId,
	parentOfferId: TradeOfferId,
	offer: Record<string, number>,
	request: Record<string, number>,
	offerAny?: boolean,
	requestAny?: boolean,
) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") {
			return yield* new WrongPhaseError({ expected: "playing", actual: state.phase })
		}
		const current = getCurrentPlayer(state)
		if (current?.userId === playerId) {
			return yield* new InvalidActionError({
				action: "counter_trade",
				reason: "Use offer_trade on your turn",
				phase: state.phase,
			})
		}
		const parent = state.activeTradeOffers.find(o => o.id === parentOfferId)
		if (!parent || parent.fromId !== current?.userId) {
			return yield* new InvalidActionError({
				action: "counter_trade",
				reason: "Invalid parent offer",
				phase: state.phase,
			})
		}
		if (!isEligibleTradeResponder(state, parent, playerId)) {
			return yield* new InvalidActionError({
				action: "counter_trade",
				reason: "Cannot counter this offer",
				phase: state.phase,
			})
		}

		const ps = getPlayerState(state, playerId)
		if (!ps) {
			return yield* new NotYourTurnError({ playerId: userIdToPlayerId(playerId) })
		}
		const sideErr = validatePlayerTradeSides(offer, request, offerAny, requestAny)
		if (sideErr) {
			return yield* new InvalidActionError({
				action: "counter_trade",
				reason: sideErr,
				phase: state.phase,
			})
		}
		if (!(offerAny ?? false) && !hasResources(ps.hand, offer)) {
			return yield* new InsufficientResourcesError({ needed: offer, have: ps.hand })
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
			activeTradeOffers: [
				...state.activeTradeOffers,
				tradeOffer as GameState["activeTradeOffers"][number],
			],
		}
		next = appendLog(next, {
			kind: "offered_trade",
			userId: playerId,
			offer: toResourceRecord(offer),
			request: toResourceRecord(request),
			offerAny: offerAny ?? false,
			requestAny: requestAny ?? false,
		})
		return next
	})
}

/** Applies the `accept trade` action to game state. */
export function handleAcceptTrade(
	state: GameState,
	playerId: UserId,
	offerId: TradeOfferId,
	acceptorGive?: Record<string, number>,
) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") {
			return yield* new WrongPhaseError({ expected: "playing", actual: state.phase })
		}
		const offer = state.activeTradeOffers.find(o => o.id === offerId)
		if (!offer) {
			return yield* new InvalidActionError({
				action: "accept_trade",
				reason: "Offer not found",
				phase: state.phase,
			})
		}
		if (!isEligibleTradeResponder(state, offer, playerId)) {
			return yield* new InvalidActionError({
				action: "accept_trade",
				reason: "Cannot accept this offer",
				phase: state.phase,
			})
		}

		const offerer = getPlayerState(state, offer.fromId)
		const acceptor = getPlayerState(state, playerId)
		if (!offerer || !acceptor) {
			return yield* new InvalidActionError({
				action: "accept_trade",
				reason: "Player not found",
				phase: state.phase,
			})
		}

		const exchange = yield* resolveTradeExchange(
			offer,
			offerer.hand,
			acceptor.hand,
			acceptorGive,
			"accept_trade",
		)

		const acceptorGiveByPlayerId: TradeOffer["acceptorGiveByPlayerId"] = {
			...offer.acceptorGiveByPlayerId,
			[playerId]: exchange.acceptorPays,
		}
		const acceptedPlayerIds = offer.acceptedPlayerIds.includes(playerId)
			? offer.acceptedPlayerIds
			: [...offer.acceptedPlayerIds, playerId]

		return {
			...state,
			activeTradeOffers: state.activeTradeOffers.map(o =>
				o.id === offerId ? { ...o, acceptorGiveByPlayerId, acceptedPlayerIds } : o,
			),
		}
	})
}

/** Applies the `confirm trade` action to game state. */
export function handleConfirmTrade(
	state: GameState,
	playerId: UserId,
	offerId: TradeOfferId,
	withPlayerId: UserId,
	offererTake?: Record<string, number>,
) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") {
			return yield* new WrongPhaseError({ expected: "playing", actual: state.phase })
		}
		const offer = state.activeTradeOffers.find(o => o.id === offerId)
		if (!offer) {
			return yield* new InvalidActionError({
				action: "confirm_trade",
				reason: "Offer not found",
				phase: state.phase,
			})
		}
		if (!canConfirmTrade(offer, playerId)) {
			return yield* new InvalidActionError({
				action: "confirm_trade",
				reason: "Cannot confirm this offer",
				phase: state.phase,
			})
		}

		if (!hasAcceptedTrade(offer, withPlayerId)) {
			return yield* new InvalidActionError({
				action: "confirm_trade",
				reason: "Player has not accepted",
				phase: state.phase,
			})
		}

		const storedGive = offer.acceptorGiveByPlayerId[withPlayerId]

		const offerer = getPlayerState(state, offer.fromId)
		const acceptor = getPlayerState(state, withPlayerId)
		if (!offerer || !acceptor) {
			return yield* new InvalidActionError({
				action: "confirm_trade",
				reason: "Player not found",
				phase: state.phase,
			})
		}

		const exchange = yield* resolveTradeExchange(
			offer,
			offerer.hand,
			acceptor.hand,
			storedGive,
			"confirm_trade",
			offererTake,
		)
		return applyTradeExchange(state, offer, withPlayerId, exchange)
	})
}

/** Applies the `reject trade` action to game state. */
export function handleRejectTrade(state: GameState, playerId: UserId, offerId: TradeOfferId) {
	return Effect.gen(function* () {
		const offer = state.activeTradeOffers.find(o => o.id === offerId)
		if (!offer) {
			return yield* new InvalidActionError({
				action: "reject_trade",
				reason: "Offer not found",
				phase: state.phase,
			})
		}
		if (!isEligibleTradeResponder(state, offer, playerId)) {
			return yield* new InvalidActionError({
				action: "reject_trade",
				reason: "Cannot reject this offer",
				phase: state.phase,
			})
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
		return next
	})
}

/** Applies the `cancel trade` action to game state. */
export function handleCancelTrade(state: GameState, playerId: UserId, offerId: TradeOfferId) {
	return Effect.gen(function* () {
		const offer = state.activeTradeOffers.find(o => o.id === offerId)
		if (!offer || !canCancelTrade(offer, playerId)) {
			return yield* new InvalidActionError({
				action: "cancel_trade",
				reason: "Cannot cancel this offer",
				phase: state.phase,
			})
		}
		const removedIds = new Set([offerId])
		if (offer.fromId === playerId) {
			for (const o of state.activeTradeOffers) {
				if (o.parentOfferId === offerId) removedIds.add(o.id)
			}
		}
		return {
			...state,
			activeTradeOffers: state.activeTradeOffers.filter(o => !removedIds.has(o.id)),
		}
	})
}
