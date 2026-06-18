import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { productionForHex } from "@/shared/game/building/validators"
import { INTERSECTION_HEXES } from "@/shared/game/topology/hexes"
import {
	BUILD_COSTS,
	RESOURCES,
	hasResources,
	type Resource,
	type ResourceHand,
} from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

const PORT_ON_NODE_BONUS = 22
const GENERIC_PORT_BONUS = 14
const RESOURCE_DIVERSITY_WEIGHT = 6

/** How much the bot values gaining or spending a resource given build goals. */
export function resourceNeedWeight(resource: Resource, hand: ResourceHand): number {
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

/** Resources at intersection. */
export function resourcesAtIntersection(state: GameState, intersectionId: number): Resource[] {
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

/** Port bonus at intersection. */
export function portBonusAtIntersection(state: GameState, intersectionId: number): number {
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

/** Resource diversity bonus. */
export function resourceDiversityBonus(resources: Resource[]): number {
	return new Set(resources).size * RESOURCE_DIVERSITY_WEIGHT
}

/** Bot produces resource. */
export function botProducesResource(state: GameState, botId: UserId, resource: Resource): boolean {
	const boardPlayerId = userIdToPlayerId(botId)
	for (const b of state.buildings) {
		if (b.playerId !== boardPlayerId) continue
		if (resourcesAtIntersection(state, b.intersectionId).includes(resource)) {
			return true
		}
	}
	return false
}

/** True when receiving one more of `resource` would enable a build the bot cannot afford now. */
export function acquiringResourceUnlocksBuild(hand: ResourceHand, resource: Resource): boolean {
	const augmented = { ...hand, [resource]: (hand[resource] ?? 0) + 1 }
	for (const cost of [BUILD_COSTS.road, BUILD_COSTS.settlement, BUILD_COSTS.city] as const) {
		if (!hasResources(hand, cost) && hasResources(augmented, cost)) {
			return true
		}
	}
	return false
}

/**
 * Whether the bot should try to acquire `resource` via player trade.
 * Seeks when lacking board production, or when production exists but one card unlocks a build.
 */
export function botShouldSeekResource(
	state: GameState,
	botId: UserId,
	resource: Resource,
	hand: ResourceHand,
): boolean {
	const need = resourceNeedWeight(resource, hand)
	if (need <= 0.6) return false

	if (!botProducesResource(state, botId, resource)) {
		return true
	}

	return acquiringResourceUnlocksBuild(hand, resource)
}

/** Score trade exchange. */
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
