import type { GameAction } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { TradeOffer } from "@/shared/game/trading/trade-offer"
import type { UserId } from "@/shared/types/ids"
import { Effect, Exit } from "effect"
import { buildBotView, type BotView } from "@/shared/game/bots/bot-view"
import { evaluatePosition, scoreAfterSimulatedAction } from "@/shared/game/bots/evaluate-position"
import {
	botShouldSeekResource,
	resourceNeedWeight,
	scoreTradeExchange,
} from "@/shared/game/bots/heuristics"
import { simulateBotAction } from "@/shared/game/bots/simulate-action"
import { toResourceRecord } from "@/shared/game/core/game-log"
import { canConfirmTrade, isEligibleTradeResponder } from "@/shared/game/trading/trade"
import { tradeOfferFirstAcceptor } from "@/shared/game/trading/trade-offer"
import { RESOURCES, type Resource, type ResourceHand, emptyHand } from "@/shared/game/types"

function handFromPartial(partial: Partial<ResourceHand>): ResourceHand {
	const hand = emptyHand()
	for (const r of RESOURCES) {
		const n = partial[r] ?? 0
		if (n > 0) hand[r] = n
	}
	return hand
}

/** Selects trade response. */
export function pickTradeResponse(
	state: GameState,
	botId: UserId,
	offer: TradeOffer,
): Effect.Effect<GameAction | null> {
	return Effect.gen(function* () {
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
		const exit = yield* simulateBotAction(state, acceptAction, botId)

		if (Exit.isSuccess(exit)) {
			const next = exit.value
			const baseScore = evaluatePosition(view, state)
			const after = scoreAfterSimulatedAction(view, next, botId)
			if (exchangeScore >= 0.5 || after >= baseScore - 1) {
				return acceptAction
			}
		}

		if (exchangeScore >= 1.2) {
			return acceptAction
		}

		return { type: "reject_trade", offerId: offer.id }
	})
}

/** Finalize a trade after acceptors are recorded (open offers and counters). */
export function pickTradeConfirmation(
	state: GameState,
	botId: UserId,
): Effect.Effect<GameAction | null> {
	return Effect.gen(function* () {
		if (state.phase !== "playing") return null

		for (const offer of state.activeTradeOffers) {
			if (!canConfirmTrade(offer, botId)) continue

			const withPlayerId = tradeOfferFirstAcceptor(offer)
			if (!withPlayerId) continue
			const action: GameAction = {
				type: "confirm_trade",
				offerId: offer.id,
				withPlayerId,
			}
			const exit = yield* simulateBotAction(state, action, botId)
			if (Exit.isSuccess(exit)) {
				return action
			}
		}

		return null
	})
}

const MIN_PLAYER_TRADE_EXCHANGE_SCORE = 1

function stableResourceBundleKey(bundle: Record<Resource, number>): string {
	return RESOURCES.filter(r => (bundle[r] ?? 0) > 0)
		.map(r => `${r}=${bundle[r]}`)
		.join(",")
}

/** Canonical key for offer/request sides (used to dedupe per-turn bot offers). */
export function playerTradeTermsKey(
	offer: Partial<ResourceHand>,
	request: Partial<ResourceHand>,
	offerAny = false,
	requestAny = false,
): string {
	return [
		offerAny ? "1" : "0",
		requestAny ? "1" : "0",
		stableResourceBundleKey(toResourceRecord(offer)),
		stableResourceBundleKey(toResourceRecord(request)),
	].join("|")
}

/** Trade terms this bot already offered since the latest turn separator. */
export function botPlayerTradeTermsOfferedThisTurn(state: GameState, botId: UserId): Set<string> {
	const keys = new Set<string>()
	for (let i = state.actionLog.length - 1; i >= 0; i--) {
		const entry = state.actionLog[i]!
		if (entry.kind === "turn_separator") break
		if (entry.kind === "offered_trade" && entry.userId === botId) {
			keys.add(playerTradeTermsKey(entry.offer, entry.request, entry.offerAny, entry.requestAny))
		}
	}
	return keys
}

/** True when some other seated player holds at least `count` of the resource. */
export function someOtherPlayerHasResource(
	state: GameState,
	botId: UserId,
	resource: Resource,
	count = 1,
): boolean {
	for (const ps of state.playerStates) {
		if (ps.userId === botId) continue
		if ((ps.hand[resource] ?? 0) >= count) return true
	}
	return false
}

/** Cheap need-based filter only; each survivor is scored once in planning. */
export function enumeratePlayerTradeOffers(state: GameState, botId: UserId): GameAction[] {
	const view = buildBotView(state, botId)
	if (!view) return []
	if (state.activeTradeOffers.some(o => o.fromId === botId)) return []
	if (!state.playerStates.some(ps => ps.userId !== botId)) return []

	const hand = view.private.hand
	const offers: GameAction[] = []
	const alreadyOffered = botPlayerTradeTermsOfferedThisTurn(state, botId)

	for (const offerRes of RESOURCES) {
		if (hand[offerRes] < 2) continue
		for (const requestRes of RESOURCES) {
			if (hand[requestRes] > 0) continue
			if (!someOtherPlayerHasResource(state, botId, requestRes, 1)) continue
			if (!botShouldSeekResource(state, botId, requestRes, hand)) continue
			const terms = { [offerRes]: 1 } as Partial<ResourceHand>
			const request = { [requestRes]: 1 } as Partial<ResourceHand>
			if (alreadyOffered.has(playerTradeTermsKey(terms, request))) continue
			const exchangeScore = scoreTradeExchange(terms, request, hand)
			if (exchangeScore <= MIN_PLAYER_TRADE_EXCHANGE_SCORE) continue
			offers.push({
				type: "offer_trade",
				offer: terms as Record<Resource, number>,
				request: request as Record<Resource, number>,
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
