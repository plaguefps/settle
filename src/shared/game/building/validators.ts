import type { Resource, Terrain } from "@/shared/game/types"
import type { PlayerId, UserId } from "@/shared/types/ids"
import {
	EDGE_COUNT,
	EDGE_INTERSECTIONS,
	INTERSECTION_COUNT,
	INTERSECTION_EDGES,
	INTERSECTION_HEXES,
	INTERSECTION_NEIGHBORS,
	isPlayableIntersection as isPlayableIntersectionId,
} from "@/shared/game/topology/hexes"
import { TERRAIN_TO_RESOURCE } from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

/** Validates that an intersection is playable. */
export function isPlayableIntersection(intersectionId: number): boolean {
	return isPlayableIntersectionId(intersectionId, INTERSECTION_HEXES)
}

/** Validates that a settlement can be built. */
export function canBuildSettlement(
	state: SettlementPlacementState,
	intersectionId: number,
	playerId: UserId,
	setup: boolean,
): boolean {
	if (!isPlayableIntersection(intersectionId)) {
		return false
	}

	const existing = state.buildings.find(b => b.intersectionId === intersectionId)
	if (existing) {
		return false
	}

	for (const neighbor of INTERSECTION_NEIGHBORS[intersectionId] ?? []) {
		if (!isPlayableIntersection(neighbor)) continue
		if (state.buildings.some(b => b.intersectionId === neighbor)) {
			return false
		}
	}

	if (!setup) {
		const connected = isConnectedToPlayer(state, intersectionId, playerId)
		if (!connected) {
			return false
		}
	}

	return true
}

type SettlementPlacementState = {
	readonly roads: ReadonlyArray<{ readonly edgeId: number; readonly playerId: PlayerId }>
	readonly buildings: ReadonlyArray<{
		readonly intersectionId: number
		readonly playerId: PlayerId
		readonly kind: "city" | "settlement"
	}>
}

type RoadPlacementState = SettlementPlacementState

/** List buildable settlement intersections. */
export function listBuildableSettlementIntersections(
	state: SettlementPlacementState,
	playerId: UserId,
	setup: boolean,
): number[] {
	const intersections: number[] = []
	for (let intersectionId = 0; intersectionId < INTERSECTION_COUNT; intersectionId++) {
		if (canBuildSettlement(state, intersectionId, playerId, setup)) {
			intersections.push(intersectionId)
		}
	}
	return intersections
}

/** Validates that a road can be built. */
export function canBuildRoad(
	state: RoadPlacementState,
	edgeId: number,
	playerId: UserId,
	setup: boolean,
	setupIntersection?: number,
): boolean {
	if (state.roads.some(r => r.edgeId === edgeId)) {
		return false
	}

	const [a, b] = EDGE_INTERSECTIONS[edgeId] ?? [-1, -1]
	if (a < 0) {
		return false
	}

	if (!isPlayableIntersection(a) && !isPlayableIntersection(b)) {
		return false
	}

	if (setup && setupIntersection !== undefined) {
		if (a !== setupIntersection && b !== setupIntersection) {
			return false
		}
		return true
	}

	const touchesPlayer =
		hasPlayerBuilding(state, a, playerId) ||
		hasPlayerBuilding(state, b, playerId) ||
		hasPlayerRoadAtNode(state, a, playerId) ||
		hasPlayerRoadAtNode(state, b, playerId)

	if (!touchesPlayer) {
		return false
	}

	return true
}

/** Gets all valid buildable road edges for a player. */
export function listBuildableRoadEdges(state: RoadPlacementState, playerId: UserId): number[] {
	const edges: number[] = []
	for (let edgeId = 0; edgeId < EDGE_COUNT; edgeId++) {
		if (canBuildRoad(state, edgeId, playerId, false)) edges.push(edgeId)
	}
	return edges
}

/** Intersections where the player can upgrade a settlement to a city. */
export function listUpgradeableCityIntersections(
	state: SettlementPlacementState,
	playerId: UserId,
): number[] {
	const boardPlayerId = userIdToPlayerId(playerId)
	return state.buildings
		.filter(b => b.playerId === boardPlayerId && b.kind === "settlement")
		.map(b => b.intersectionId)
}

function hasPlayerBuilding(state: RoadPlacementState, node: number, playerId: UserId): boolean {
	const boardPlayerId = userIdToPlayerId(playerId)
	return state.buildings.some(b => b.intersectionId === node && b.playerId === boardPlayerId)
}

function hasPlayerRoadAtNode(state: RoadPlacementState, node: number, playerId: UserId): boolean {
	const boardPlayerId = userIdToPlayerId(playerId)
	for (const e of INTERSECTION_EDGES[node] ?? []) {
		if (state.roads.some(r => r.edgeId === e && r.playerId === boardPlayerId)) return true
	}
	return false
}

function isConnectedToPlayer(
	state: RoadPlacementState,
	intersectionId: number,
	playerId: UserId,
): boolean {
	if (state.buildings.length === 0) return true
	const boardPlayerId = userIdToPlayerId(playerId)
	const visited = new Set<number>()
	const queue = [intersectionId]
	visited.add(intersectionId)

	while (queue.length > 0) {
		const node = queue.shift()!
		if (hasPlayerBuilding(state, node, playerId)) return true
		const edges = INTERSECTION_EDGES[node] ?? []
		for (const edgeId of edges) {
			if (!state.roads.some(r => r.edgeId === edgeId && r.playerId === boardPlayerId)) continue
			const [a, b] = EDGE_INTERSECTIONS[edgeId]!
			const next = a === node ? b : a
			if (!visited.has(next)) {
				visited.add(next)
				queue.push(next)
			}
		}
	}
	return false
}

/** Maps a given terrain to its corresponding resource. */
export function productionForHex(terrain: Terrain): Resource | null {
	if (terrain === "desert") return null
	return TERRAIN_TO_RESOURCE[terrain]
}

/** Gets all the intersections for a given hexId. */
export function intersectionsForHex(hexId: number): number[] {
	const result: number[] = []
	for (let i = 0; i < INTERSECTION_HEXES.length; i++) {
		if (INTERSECTION_HEXES[i]?.includes(hexId)) result.push(i)
	}
	return result
}

/** Building placement state. */
export type BuildingPlacementState = Pick<SettlementPlacementState, "buildings">

/** Gets all players on a given hex and their total VP value on that hex. */
export function getPlayersOnHex(
	state: BuildingPlacementState,
	hexId: number,
): { playerId: PlayerId; amount: number }[] {
	const intersections = intersectionsForHex(hexId)
	const grants: { playerId: PlayerId; amount: number }[] = []

	for (const intId of intersections) {
		const building = state.buildings.find(b => b.intersectionId === intId)
		if (!building) continue
		const amount = building.kind === "settlement" ? 1 : 2
		const existing = grants.find(g => g.playerId === building.playerId)
		if (existing) existing.amount += amount
		else grants.push({ playerId: building.playerId, amount })
	}
	return grants
}
