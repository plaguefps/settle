import type { BotView } from "@/game/bots/bot-view"
import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { productionScoreAtIntersection } from "@/game/bots/evaluate-position"
import { scoreSetupIntersection } from "@/game/bots/setup-scoring"
import { listBuildableSettlementIntersections } from "@/game/rules/validators"
import {
	BUILD_COSTS,
	RESOURCES,
	hasResources,
	type Resource,
	type ResourceHand,
} from "@/game/types"

const ROAD_EXPANSION_BONUS = 28
const SETTLEMENT_ACTION_BONUS = 22
const CITY_ACTION_BONUS = 14
const DEV_CARD_IDLE_BONUS = 16
const BANK_TRADE_PENALTY = 6

function resourceNeedWeight(resource: Resource, hand: ResourceHand): number {
	let need = 0
	for (const cost of [BUILD_COSTS.road, BUILD_COSTS.settlement, BUILD_COSTS.city] as const) {
		const partial = cost as Partial<ResourceHand>
		need = Math.max(need, partial[resource] ?? 0)
	}
	const have = hand[resource] ?? 0
	if (have >= need) return 0.6
	if (have === 0) return 2
	return 1.4
}

export function scoreTradeExchange(
	give: Partial<ResourceHand>,
	receive: Partial<ResourceHand>,
	hand: ResourceHand,
): number {
	let score = 0
	for (const r of RESOURCES) {
		const g = give[r] ?? 0
		const rcv = receive[r] ?? 0
		score += rcv * resourceNeedWeight(r, hand)
		score -= g * resourceNeedWeight(r, hand)
	}
	return score
}

function settlementsReachable(state: GameState, playerId: string): number[] {
	return listBuildableSettlementIntersections(state, playerId, false)
}

export function scoreRoadExpansion(state: GameState, playerId: string, edgeId: number): number {
	const hypothetical: GameState = {
		...state,
		roads: [...state.roads, { edgeId, playerId }],
	}
	const before = new Set(settlementsReachable(state, playerId))
	const after = settlementsReachable(hypothetical, playerId)
	let bonus = 0
	for (const id of after) {
		if (before.has(id)) continue
		bonus += productionScoreAtIntersection(hypothetical, id) * 0.4
		bonus += scoreSetupIntersection(hypothetical, id, playerId, 0) * 0.15
	}
	if (after.length > before.size) bonus += ROAD_EXPANSION_BONUS
	return bonus
}

function canAffordAnyExpansion(hand: ResourceHand): boolean {
	return (
		hasResources(hand, BUILD_COSTS.road) ||
		hasResources(hand, BUILD_COSTS.settlement) ||
		hasResources(hand, BUILD_COSTS.city)
	)
}

export function scoreActionBonus(
	state: GameState,
	botId: string,
	action: GameAction,
	view: BotView,
): number {
	const hand = view.private.hand

	switch (action.type) {
		case "build_road":
			return scoreRoadExpansion(state, botId, action.edgeId)
		case "build_settlement":
			return (
				SETTLEMENT_ACTION_BONUS + productionScoreAtIntersection(state, action.intersectionId) * 0.2
			)
		case "build_city":
			return CITY_ACTION_BONUS
		case "buy_dev_card":
			if (canAffordAnyExpansion(hand)) return -4
			if (state.devDeck.length <= 3) return 4
			return DEV_CARD_IDLE_BONUS
		case "bank_trade":
			return BANK_TRADE_PENALTY
		case "offer_trade":
			return 4
		default:
			return 0
	}
}

/** True when this bank trade puts the bot within one resource of settlement or city. */
export function bankTradeEnablesBuild(
	state: GameState,
	playerId: string,
	give: Partial<ResourceHand>,
	receive: Partial<ResourceHand>,
): boolean {
	const ps = state.playerStates.find(p => p.userId === playerId)
	if (!ps) return false
	const after = { ...ps.hand }
	for (const r of RESOURCES) {
		after[r] = (after[r] ?? 0) - (give[r] ?? 0) + (receive[r] ?? 0)
	}
	if (hasResources(after, BUILD_COSTS.settlement)) return true
	if (hasResources(after, BUILD_COSTS.city)) {
		for (const b of state.buildings) {
			if (b.playerId === playerId && b.kind === "settlement") return true
		}
	}
	if (hasResources(after, BUILD_COSTS.road)) {
		const spots = settlementsReachable(state, playerId)
		if (spots.length === 0) return true
	}
	return false
}

export function wouldBenefitFromDevCard(view: BotView, state: GameState): boolean {
	const hand = view.private.hand
	if (!hasResources(hand, BUILD_COSTS.devCard)) return false
	if (state.devDeck.length === 0) return false
	if (!canAffordAnyExpansion(hand)) return true
	const settlements = settlementsReachable(state, view.selfId)
	if (settlements.length > 0) return false
	if (!hasResources(hand, BUILD_COSTS.city)) return true
	return false
}
