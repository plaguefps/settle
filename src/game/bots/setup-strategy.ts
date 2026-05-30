import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { scoreSetupIntersection } from "@/game/bots/setup-scoring"
import { canBuildRoad, canBuildSettlement, productionForHex } from "@/game/rules/validators"
import {
	EDGE_INTERSECTIONS,
	INTERSECTION_COUNT,
	INTERSECTION_EDGES,
	INTERSECTION_HEXES,
} from "@/game/topology/hexes"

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

/** Selects setup settlement. */
export function pickSetupSettlement(state: GameState, playerId: string): number | null {
	let best: number | null = null
	let bestScore = -Infinity
	for (let intersectionId = 0; intersectionId < INTERSECTION_COUNT; intersectionId++) {
		if (Result.isError(canBuildSettlement(state, intersectionId, playerId, true))) continue
		const score = scoreSetupIntersection(
			state,
			intersectionId,
			playerId,
			round2StartingResourceBonus(state, intersectionId),
		)
		if (score > bestScore) {
			bestScore = score
			best = intersectionId
		}
	}
	return best
}

/** Selects setup road. */
export function pickSetupRoad(
	state: GameState,
	playerId: string,
	settlementIntersection: number,
): number | null {
	const adjacent = INTERSECTION_EDGES[settlementIntersection] ?? []
	const valid: number[] = []
	for (const edgeId of adjacent) {
		if (Result.isOk(canBuildRoad(state, edgeId, playerId, true, settlementIntersection))) {
			valid.push(edgeId)
		}
	}
	if (valid.length === 0) return null

	let best: number | null = null
	let bestScore = -Infinity
	for (const edgeId of valid) {
		const score = scoreSetupRoad(state, edgeId, playerId, settlementIntersection)
		if (score > bestScore) {
			bestScore = score
			best = edgeId
		}
	}
	return best
}

function scoreSetupRoad(
	state: GameState,
	edgeId: number,
	playerId: string,
	settlementIntersection: number,
): number {
	const [a, b] = EDGE_INTERSECTIONS[edgeId] ?? [-1, -1]
	let score = 0
	for (const node of [a, b]) {
		if (node < 0 || node === settlementIntersection) continue
		if (Result.isOk(canBuildSettlement(state, node, playerId, true))) {
			score += scoreSetupIntersection(state, node, playerId, 0) * 0.35
		}
	}
	return score
}

/** First legal setup action when heuristic picker returns null. */
export function pickFallbackSetupAction(state: GameState, playerId: string): GameAction | null {
	const pending = state.setupPendingIntersection
	if (pending !== null) {
		for (const edgeId of INTERSECTION_EDGES[pending] ?? []) {
			if (Result.isOk(canBuildRoad(state, edgeId, playerId, true, pending))) {
				return { type: "setup_build_road", edgeId }
			}
		}
		return null
	}
	for (let intersectionId = 0; intersectionId < INTERSECTION_COUNT; intersectionId++) {
		if (Result.isOk(canBuildSettlement(state, intersectionId, playerId, true))) {
			return { type: "setup_build_settlement", intersectionId }
		}
	}
	return null
}

/** Selects setup action. */
export function chooseSetupAction(state: GameState, playerId: string): GameAction | null {
	if (state.setupPendingIntersection !== null) {
		const road = pickSetupRoad(state, playerId, state.setupPendingIntersection)
		if (road != null) return { type: "setup_build_road", edgeId: road }
		return pickFallbackSetupAction(state, playerId)
	}
	const settlement = pickSetupSettlement(state, playerId)
	if (settlement != null) return { type: "setup_build_settlement", intersectionId: settlement }
	return pickFallbackSetupAction(state, playerId)
}
