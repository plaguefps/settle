import type { GameState } from "@/game/state/types"
import type { Resource } from "@/game/types"
import { productionScoreAtIntersection } from "@/game/bots/evaluate-position"
import { productionForHex } from "@/game/rules/validators"
import { INTERSECTION_HEXES, INTERSECTION_NEIGHBORS } from "@/game/topology/hexes"

const PORT_ON_NODE_BONUS = 22
const GENERIC_PORT_BONUS = 14
const RESOURCE_DIVERSITY_WEIGHT = 6
const OPPONENT_ADJACENT_PENALTY = 35
const OPPONENT_NEAR_PENALTY = 12
const CONTESTED_HEX_PENALTY = 18

function resourcesAtIntersection(state: GameState, intersectionId: number): Resource[] {
	const board = state.board
	if (!board) return []
	const resources: Resource[] = []
	for (const hexId of INTERSECTION_HEXES[intersectionId] ?? []) {
		const hex = board.hexes[hexId]
		if (!hex || hex.terrain === "desert") continue
		const r = productionForHex(hex.terrain)
		if (r) resources.push(r)
	}
	return resources
}

function portBonusAtIntersection(state: GameState, intersectionId: number): number {
	const board = state.board
	if (!board) return 0
	let bonus = 0
	for (const port of board.ports) {
		if (port.intersectionIds[0] !== intersectionId && port.intersectionIds[1] !== intersectionId) {
			continue
		}
		if (port.type === "generic_3") bonus += GENERIC_PORT_BONUS
		if (port.type === "special_2" && port.resource) bonus += PORT_ON_NODE_BONUS
	}
	return bonus
}

function diversityBonus(resources: Resource[]): number {
	const unique = new Set(resources)
	return unique.size * RESOURCE_DIVERSITY_WEIGHT
}

/** Penalize spots crowded by other players or hotly contested production. */
function contestPenalty(state: GameState, intersectionId: number, playerId: string): number {
	let penalty = 0
	const myResources = new Set<Resource>()

	for (const b of state.buildings) {
		if (b.playerId === playerId) {
			for (const r of resourcesAtIntersection(state, b.intersectionId)) {
				myResources.add(r)
			}
		}
	}

	for (const b of state.buildings) {
		if (b.playerId === playerId) continue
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

export function scoreSetupIntersection(
	state: GameState,
	intersectionId: number,
	playerId: string,
	round2ResourceBonus: number,
): number {
	const resources = resourcesAtIntersection(state, intersectionId)
	return (
		productionScoreAtIntersection(state, intersectionId) +
		portBonusAtIntersection(state, intersectionId) +
		diversityBonus(resources) +
		round2ResourceBonus -
		contestPenalty(state, intersectionId, playerId)
	)
}
