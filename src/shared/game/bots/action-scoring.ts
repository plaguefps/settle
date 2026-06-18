import type { BotView } from "@/shared/game/bots/bot-view"
import type { GameAction } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { productionScoreAtIntersection } from "@/shared/game/bots/evaluate-position"
import { scoreSetupIntersection } from "@/shared/game/bots/setup-scoring"
import { listBuildableSettlementIntersections } from "@/shared/game/building/validators"
import { pickAutoRobberHex, scoreRobberHexImpact } from "@/shared/game/turn-timer"
import { BUILD_COSTS, RESOURCES, hasResources, type ResourceHand } from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

const ROAD_EXPANSION_BONUS = 28
const SETTLEMENT_ACTION_BONUS = 22
const CITY_ACTION_BONUS = 14
const DEV_CARD_IDLE_BONUS = 16
const DEV_CARD_STRATEGIC_BONUS = 26
const BANK_TRADE_PENALTY = 6
const PRE_ROLL_KNIGHT_BONUS = 24

function settlementsReachable(state: GameState, playerId: UserId): number[] {
	return listBuildableSettlementIntersections(state, playerId, false)
}

/** Score road expansion. */
export function scoreRoadExpansion(state: GameState, playerId: UserId, edgeId: number): number {
	const hypothetical: GameState = {
		...state,
		roads: [...state.roads, { edgeId, playerId: userIdToPlayerId(playerId) }],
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

/** Score action bonus. */
export function scoreActionBonus(
	state: GameState,
	botId: UserId,
	action: GameAction,
	view: BotView,
): number {
	const hand = view.private.hand

	switch (action.type) {
		case "activate_knight": {
			if (state.hasRolled) return 0
			const hexId = pickAutoRobberHex(state)
			if (hexId == null) return 0
			const impact = scoreRobberHexImpact(state, hexId, botId)
			if (impact != null && impact > 20) return PRE_ROLL_KNIGHT_BONUS + impact * 0.3
			return 0
		}
		case "build_road":
		case "place_road_building":
			return scoreRoadExpansion(state, botId, action.edgeId)
		case "build_settlement":
			return (
				SETTLEMENT_ACTION_BONUS + productionScoreAtIntersection(state, action.intersectionId) * 0.2
			)
		case "build_city":
			return CITY_ACTION_BONUS
		case "buy_dev_card": {
			if (canAffordAnyExpansion(hand)) return -4
			if (wouldBenefitFromDevCard(view, state)) return DEV_CARD_STRATEGIC_BONUS
			if (state.devDeck.length <= 3) return 4
			return DEV_CARD_IDLE_BONUS
		}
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
	playerId: UserId,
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
			if (b.playerId === userIdToPlayerId(playerId) && b.kind === "settlement") return true
		}
	}
	if (hasResources(after, BUILD_COSTS.road)) {
		const spots = settlementsReachable(state, playerId)
		if (spots.length === 0) return true
	}
	return false
}

/** Would benefit from dev card. */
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
