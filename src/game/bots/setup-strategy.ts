import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { productionScoreAtIntersection } from "@/game/bots/evaluate-position"
import {
	canBuildRoad,
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
	productionForHex,
} from "@/game/rules/validators"
import { EDGE_INTERSECTIONS, INTERSECTION_HEXES } from "@/game/topology/hexes"

function round2StartingResourceBonus(state: GameState, intersectionId: number): number {
	if (state.setupRound !== 2 || !state.board) return 0
	let bonus = 0
	for (const hexId of INTERSECTION_HEXES[intersectionId] ?? []) {
		const hex = state.board.hexes[hexId]
		if (!hex || hex.terrain === "desert") continue
		const resource = productionForHex(hex.terrain)
		if (resource) bonus += 15
	}
	return bonus
}

export function pickSetupSettlement(state: GameState, playerId: string): number | null {
	const candidates = listBuildableSettlementIntersections(state, playerId, true)
	if (candidates.length === 0) return null

	let best: number | null = null
	let bestScore = -1
	for (const id of candidates) {
		const score = productionScoreAtIntersection(state, id) + round2StartingResourceBonus(state, id)
		if (score > bestScore) {
			bestScore = score
			best = id
		}
	}
	return best
}

export function pickSetupRoad(
	state: GameState,
	playerId: string,
	settlementIntersection: number,
): number | null {
	const valid: number[] = []
	for (const edgeId of listBuildableRoadEdges(state, playerId)) {
		if (Result.isOk(canBuildRoad(state, edgeId, playerId, true, settlementIntersection))) {
			valid.push(edgeId)
		}
	}
	if (valid.length === 0) return null

	let best: number | null = null
	let bestScore = -1
	for (const edgeId of valid) {
		const score = scoreSetupRoad(state, edgeId, playerId)
		if (score > bestScore) {
			bestScore = score
			best = edgeId
		}
	}
	return best
}

function scoreSetupRoad(state: GameState, edgeId: number, playerId: string): number {
	const [a, b] = EDGE_INTERSECTIONS[edgeId] ?? [-1, -1]
	let score = 0
	for (const node of [a, b]) {
		if (node < 0) continue
		if (state.buildings.some(b => b.intersectionId === node && b.playerId === playerId)) {
			score += productionScoreAtIntersection(state, node) * 0.5
		}
		score += productionScoreAtIntersection(state, node) * 0.3
	}
	return score
}
