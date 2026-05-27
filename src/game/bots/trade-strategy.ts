import type { GameAction } from "@/game/protocol/messages"
import type { GameState, TradeOffer } from "@/game/state/types"
import { Result } from "better-result"
import { scoreTradeExchange } from "@/game/bots/action-scoring"
import { buildBotView, type BotView } from "@/game/bots/bot-view"
import { evaluatePosition, scoreAfterSimulatedAction } from "@/game/bots/evaluate-position"
import { isEligibleTradeResponder } from "@/game/rules/trade"
import { applyAction } from "@/game/state/apply-action"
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
	const sim = applyAction(structuredClone(state), acceptAction, botId)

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

export function pickPlayerTradeOffer(state: GameState, botId: string): GameAction | null {
	const view = buildBotView(state, botId)
	if (!view) return null
	if (state.activeTradeOffers.some(o => o.fromId === botId)) return null

	const hand = view.private.hand
	let bestOffer: Resource | null = null
	let bestRequest: Resource | null = null
	let bestScore = 1

	for (const offerRes of RESOURCES) {
		if (hand[offerRes] < 2) continue
		for (const requestRes of RESOURCES) {
			if (hand[requestRes] > 0) continue
			const score = scoreTradeExchange({ [offerRes]: 1 }, { [requestRes]: 1 }, hand)
			if (score > bestScore) {
				bestScore = score
				bestOffer = offerRes
				bestRequest = requestRes
			}
		}
	}

	if (!bestOffer || !bestRequest) return null

	const action: GameAction = {
		type: "offer_trade",
		offer: { [bestOffer]: 1 } as Record<Resource, number>,
		request: { [bestRequest]: 1 } as Record<Resource, number>,
	}
	if (Result.isError(applyAction(structuredClone(state), action, botId))) return null
	return action
}

export function pickMonopolyResource(view: BotView): Resource {
	let best: Resource = "lumber"
	let bestCount = 0
	for (const r of RESOURCES) {
		let total = 0
		for (const opp of view.public.playerStates) {
			if (opp.userId === view.selfId) continue
			total += opp.resourceCount
		}
		if (total > bestCount) {
			bestCount = total
			best = r
		}
	}
	return best
}
