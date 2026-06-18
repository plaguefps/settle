import type { GameState } from "@/shared/game/protocol/state/game"
import type { Resource } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"
import { productionScoreAtIntersection } from "@/shared/game/bots/evaluate-position"
import {
	portBonusAtIntersection,
	resourceDiversityBonus,
	resourcesAtIntersection,
} from "@/shared/game/bots/heuristics"
import { INTERSECTION_HEXES, INTERSECTION_NEIGHBORS } from "@/shared/game/topology/hexes"
import { userIdToPlayerId } from "@/shared/types/ids"

const OPPONENT_ADJACENT_PENALTY = 35
const OPPONENT_NEAR_PENALTY = 12
const CONTESTED_HEX_PENALTY = 18

/** Penalize spots crowded by other players or hotly contested production. */
function contestPenalty(state: GameState, intersectionId: number, playerId: UserId): number {
	const boardPlayerId = userIdToPlayerId(playerId)
	let penalty = 0
	const myResources = new Set<Resource>()

	for (const b of state.buildings) {
		if (b.playerId === boardPlayerId) {
			for (const r of resourcesAtIntersection(state, b.intersectionId)) {
				myResources.add(r)
			}
		}
	}

	for (const b of state.buildings) {
		if (b.playerId === boardPlayerId) continue
		const neighbors = INTERSECTION_NEIGHBORS[b.intersectionId] ?? []
		if (neighbors.includes(intersectionId)) {
			penalty += OPPONENT_ADJACENT_PENALTY
		}
		for (const n of neighbors) {
			const nn = INTERSECTION_NEIGHBORS[n] ?? []
			if (nn.includes(intersectionId)) penalty += OPPONENT_NEAR_PENALTY
		}
	}

	const here = resourcesAtIntersection(state, intersectionId)
	for (const r of here) {
		if (myResources.has(r)) penalty += CONTESTED_HEX_PENALTY * 0.5
	}

	const hexIds = INTERSECTION_HEXES[intersectionId] ?? []
	for (const hexId of hexIds) {
		let occupants = 0
		for (const b of state.buildings) {
			const touches = (INTERSECTION_HEXES[b.intersectionId] ?? []).includes(hexId)
			if (touches) occupants++
		}
		if (occupants >= 2) penalty += CONTESTED_HEX_PENALTY
	}

	return penalty
}

/** Score setup intersection. */
export function scoreSetupIntersection(
	state: GameState,
	intersectionId: number,
	playerId: UserId,
	round2ResourceBonus: number,
): number {
	const resources = resourcesAtIntersection(state, intersectionId)
	return (
		productionScoreAtIntersection(state, intersectionId) +
		portBonusAtIntersection(state, intersectionId) +
		resourceDiversityBonus(resources) +
		round2ResourceBonus -
		contestPenalty(state, intersectionId, playerId)
	)
}
