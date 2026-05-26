import type { GameAction } from "@/game/protocol/messages"
import type { GameState, TradeOffer } from "@/game/state/types"
import { Result } from "better-result"
import { buildBotView, type BotView } from "@/game/bots/bot-view"
import { evaluatePosition, scoreAfterSimulatedAction } from "@/game/bots/evaluate-position"
import { isEligibleTradeResponder } from "@/game/rules/trade"
import { applyAction } from "@/game/state/apply-action"
import { RESOURCES, type Resource, type ResourceHand, emptyHand } from "@/game/types"

const ACCEPT_MARGIN = 2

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

	const baseScore = evaluatePosition(view, state)

	if (offer.offerAny && !offer.requestAny) {
		return { type: "reject_trade", offerId: offer.id }
	}

	if (!offer.requestAny && !offer.offerAny) {
		const give = handFromPartial(offer.request)
		for (const r of RESOURCES) {
			if (give[r] > view.private.hand[r]) {
				return { type: "reject_trade", offerId: offer.id }
			}
		}
		const acceptAction: GameAction = {
			type: "accept_trade",
			offerId: offer.id,
		}
		const sim = applyAction(structuredClone(state), acceptAction, botId)
		if (Result.isOk(sim)) {
			const after = scoreAfterSimulatedAction(view, sim.value, botId)
			if (after >= baseScore + ACCEPT_MARGIN) return acceptAction
		}
	}

	return { type: "reject_trade", offerId: offer.id }
}

export function pickPlayerTradeOffer(state: GameState, botId: string): GameAction | null {
	const view = buildBotView(state, botId)
	if (!view) return null
	if (state.activeTradeOffers.some(o => o.fromId === botId)) return null

	const hand = view.private.hand
	const surplus = RESOURCES.filter(r => hand[r] >= 4)
	const need = RESOURCES.filter(r => hand[r] === 0)

	if (surplus.length === 0 || need.length === 0) return null

	const offerRes = surplus[0]!
	const requestRes = need[0]!

	const action: GameAction = {
		type: "offer_trade",
		offer: { [offerRes]: 1 } as Record<Resource, number>,
		request: { [requestRes]: 1 } as Record<Resource, number>,
	}
	const sim = applyAction(structuredClone(state), action, botId)
	if (Result.isError(sim)) return null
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
