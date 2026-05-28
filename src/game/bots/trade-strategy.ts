import type { GameAction } from "@/game/protocol/messages"
import type { GameState, TradeOffer } from "@/game/state/types"
import { Result } from "better-result"
import { buildBotView, type BotView } from "@/game/bots/bot-view"
import { evaluatePosition, scoreAfterSimulatedAction } from "@/game/bots/evaluate-position"
import { scoreTradeExchange } from "@/game/bots/heuristics"
import { resourceNeedWeight } from "@/game/bots/heuristics"
import { simulateBotAction } from "@/game/bots/simulate-action"
import { canConfirmTrade, isEligibleTradeResponder } from "@/game/rules/trade"
import { tradeOfferAcceptedIds } from "@/game/rules/trade-offer"
import { RESOURCES, type Resource, type ResourceHand, emptyHand } from "@/game/types"

function handFromPartial(partial: Partial<ResourceHand>): ResourceHand {
	const hand = emptyHand()
	for (const r of RESOURCES) {
		const n = partial[r] ?? 0
		if (n > 0) hand[r] = n
	}
	return hand
}

export function pickTradeResponse(
	state: GameState,
	botId: string,
	offer: TradeOffer,
): GameAction | null {
	if (!isEligibleTradeResponder(state, offer, botId)) return null

	const view = buildBotView(state, botId)
	if (!view) return null

	if (offer.offerAny || offer.requestAny) {
		return { type: "reject_trade", offerId: offer.id }
	}

	const give = handFromPartial(offer.request)
	const receive = handFromPartial(offer.offer)

	for (const r of RESOURCES) {
		if (give[r] > view.private.hand[r]) {
			return { type: "reject_trade", offerId: offer.id }
		}
	}

	const exchangeScore = scoreTradeExchange(give, receive, view.private.hand)
	const acceptAction: GameAction = { type: "accept_trade", offerId: offer.id }
	const sim = simulateBotAction(state, acceptAction, botId)

	if (Result.isOk(sim)) {
		const baseScore = evaluatePosition(view, state)
		const after = scoreAfterSimulatedAction(view, sim.value, botId)
		if (exchangeScore >= 0.5 || after >= baseScore - 1) {
			return acceptAction
		}
	}

	if (exchangeScore >= 1.2) {
		return acceptAction
	}

	return { type: "reject_trade", offerId: offer.id }
}

/** Finalize a trade after acceptors are recorded (open offers and counters). */
export function pickTradeConfirmation(state: GameState, botId: string): GameAction | null {
	if (state.phase !== "playing") return null

	for (const offer of state.activeTradeOffers) {
		if (!canConfirmTrade(offer, botId)) continue

		const acceptors = tradeOfferAcceptedIds(offer)
		if (acceptors.length === 0) continue

		const view = buildBotView(state, botId)
		if (!view) continue

		const baseScore = evaluatePosition(view, state)
		let best: GameAction | null = null
		let bestScore = -Infinity

		for (const withPlayerId of acceptors) {
			const action: GameAction = {
				type: "confirm_trade",
				offerId: offer.id,
				withPlayerId,
			}
			const sim = simulateBotAction(state, action, botId)
			if (Result.isError(sim)) continue
			const score = scoreAfterSimulatedAction(view, sim.value, botId)
			if (score > bestScore) {
				bestScore = score
				best = action
			}
		}

		if (best && bestScore >= baseScore - 1) {
			return best
		}
	}

	return null
}

const MIN_PLAYER_TRADE_EXCHANGE_SCORE = 1

/** Cheap need-based filter only; each survivor is scored once in planning. */
export function enumeratePlayerTradeOffers(state: GameState, botId: string): GameAction[] {
	const view = buildBotView(state, botId)
	if (!view) return []
	if (state.activeTradeOffers.some(o => o.fromId === botId)) return []

	const hand = view.private.hand
	const offers: GameAction[] = []

	for (const offerRes of RESOURCES) {
		if (hand[offerRes] < 2) continue
		for (const requestRes of RESOURCES) {
			if (hand[requestRes] > 0) continue
			const exchangeScore = scoreTradeExchange({ [offerRes]: 1 }, { [requestRes]: 1 }, hand)
			if (exchangeScore <= MIN_PLAYER_TRADE_EXCHANGE_SCORE) continue
			offers.push({
				type: "offer_trade",
				offer: { [offerRes]: 1 } as Record<Resource, number>,
				request: { [requestRes]: 1 } as Record<Resource, number>,
			})
		}
	}

	return offers
}

/** Pick the resource this bot needs most (private hand only — fair vs hidden opponent hands). */
export function pickMonopolyResource(view: BotView): Resource {
	let best: Resource = RESOURCES[0]!
	let bestWeight = -Infinity
	for (const r of RESOURCES) {
		const weight = resourceNeedWeight(r, view.private.hand)
		if (weight > bestWeight) {
			bestWeight = weight
			best = r
		}
	}
	return best
}
