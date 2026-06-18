import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { buildBotView, type BotView } from "@/shared/game/bots/bot-view"
import { productionForHex } from "@/shared/game/building/validators"
import { intersectionsForHex } from "@/shared/game/building/validators"
import { getPlayerPortAccess } from "@/shared/game/trading/trade"
import { diceRollWeight } from "@/shared/game/turn-timer"
import { BUILD_COSTS, RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

const VP_WEIGHT = 100
const PRODUCTION_WEIGHT = 8
const PORT_WEIGHT = 12
const ROAD_WEIGHT = 3
const ARMY_WEIGHT = 15
const HAND_BUILD_WEIGHT = 5
const WIN_DISTANCE_WEIGHT = 50

function selfPublic(view: BotView) {
	return view.public.playerStates.find(p => p.userId === view.selfId)
}

/** Self victory points. */
export function selfVictoryPoints(view: BotView): number {
	return view.private.totalVictoryPoints
}

/** Production score at intersection. */
export function productionScoreAtIntersection(state: GameState, intersectionId: number): number {
	const board = state.board
	if (!board) return 0
	const hexIds = intersectionsForHex(intersectionId)
	let score = 0
	for (const hexId of hexIds) {
		const hex = board.hexes[hexId]
		if (!hex || hex.terrain === "desert" || hex.number == null) continue
		const resource = productionForHex(hex.terrain)
		if (!resource) continue
		const weight = diceRollWeight(hex.number)
		score += weight * resourceValue(resource)
	}
	return score
}

function resourceValue(resource: Resource): number {
	switch (resource) {
		case "ore":
			return 1.2
		case "grain":
			return 1.1
		case "wool":
			return 1
		case "lumber":
			return 1
		case "brick":
			return 1
		default:
			return 1
	}
}

function handBuildPotential(hand: ResourceHand): number {
	let score = 0
	for (const piece of ["road", "settlement", "city", "devCard"] as const) {
		const cost = BUILD_COSTS[piece]
		if (canAfford(hand, cost)) {
			if (piece === "city") score += 2
			else if (piece === "settlement") score += 2
			else if (piece === "road") score += 2
			else score += 1
		}
	}
	return score
}

function canAfford(hand: ResourceHand, cost: Partial<ResourceHand>): boolean {
	for (const r of RESOURCES) {
		if ((hand[r] ?? 0) < (cost[r] ?? 0)) return false
	}
	return true
}

/** Position score from fair information only (BotView + public board on state). */
export function evaluatePosition(view: BotView, state: GameState): number {
	const me = selfPublic(view)
	if (!me) return 0

	let score = selfVictoryPoints(view) * VP_WEIGHT
	score += me.longestRoad * ROAD_WEIGHT
	if (view.public.longestRoadPlayerId === view.selfId) score += 20
	if (view.public.largestArmyPlayerId === view.selfId) score += ARMY_WEIGHT
	score += me.knightsPlayed * 2

	const ports = getPlayerPortAccess(state, view.selfId)
	score += ports.special2.size * PORT_WEIGHT
	if (ports.generic3) score += PORT_WEIGHT

	const selfBoardId = userIdToPlayerId(view.selfId)
	for (const b of state.buildings) {
		if (b.playerId !== selfBoardId) continue
		score += productionScoreAtIntersection(state, b.intersectionId) * PRODUCTION_WEIGHT
	}

	score += handBuildPotential(view.private.hand) * HAND_BUILD_WEIGHT

	const vpTarget = view.public.settings.victoryPoints
	const distance = Math.max(0, vpTarget - selfVictoryPoints(view))
	score -= distance * WIN_DISTANCE_WEIGHT

	for (const opp of view.public.playerStates) {
		if (opp.userId === view.selfId) continue
		score -= opp.victoryPoints * (VP_WEIGHT * 0.6)
		if (opp.resourceCount >= 8) score -= 5
	}

	return score
}

/** Score after simulated action. */
export function scoreAfterSimulatedAction(
	_viewBefore: BotView,
	stateAfter: GameState,
	botId: UserId,
): number {
	const viewAfter = buildBotView(stateAfter, botId)
	if (!viewAfter) return -Infinity
	return evaluatePosition(viewAfter, stateAfter)
}
