import type { GameState } from "../state/types"
import type { Resource, Terrain } from "../types"
import { Result } from "better-result"
import { InvalidPlacementError } from "@/errors/game"
import {
	EDGE_COUNT,
	EDGE_INTERSECTIONS,
	INTERSECTION_COUNT,
	INTERSECTION_EDGES,
	INTERSECTION_HEXES,
	INTERSECTION_NEIGHBORS,
	isPlayableIntersection as isPlayableIntersectionId,
} from "../topology/hexes"
import { TERRAIN_TO_RESOURCE } from "../types"

export function isPlayableIntersection(intersectionId: number): boolean {
	return isPlayableIntersectionId(intersectionId, INTERSECTION_HEXES)
}

export function canPlaceSettlement(
	state: SettlementPlacementState,
	intersectionId: number,
	playerId: string,
	setup: boolean,
): Result<void, InvalidPlacementError> {
	if (!isPlayableIntersection(intersectionId)) {
		return Result.err(new InvalidPlacementError({ reason: "Invalid intersection" }))
	}

	const existing = state.buildings.find(b => b.intersectionId === intersectionId)
	if (existing) {
		return Result.err(new InvalidPlacementError({ reason: "Intersection occupied" }))
	}

	for (const neighbor of INTERSECTION_NEIGHBORS[intersectionId] ?? []) {
		if (!isPlayableIntersection(neighbor)) continue
		if (state.buildings.some(b => b.intersectionId === neighbor)) {
			return Result.err(new InvalidPlacementError({ reason: "Distance rule violated" }))
		}
	}

	if (!setup) {
		const connected = isConnectedToPlayer(state, intersectionId, playerId)
		if (!connected) {
			return Result.err(new InvalidPlacementError({ reason: "Must connect to your road network" }))
		}
	}

	return Result.ok(undefined)
}

type SettlementPlacementState = Pick<GameState, "roads" | "buildings">

type RoadPlacementState = Pick<GameState, "roads" | "buildings">

export function listPlaceableSettlementIntersections(
	state: SettlementPlacementState,
	playerId: string,
	setup: boolean,
): number[] {
	const intersections: number[] = []
	for (let intersectionId = 0; intersectionId < INTERSECTION_COUNT; intersectionId++) {
		if (Result.isOk(canPlaceSettlement(state, intersectionId, playerId, setup))) {
			intersections.push(intersectionId)
		}
	}
	return intersections
}

export function canPlaceRoad(
	state: RoadPlacementState,
	edgeId: number,
	playerId: string,
	setup: boolean,
	setupIntersection?: number,
): Result<void, InvalidPlacementError> {
	if (state.roads.some(r => r.edgeId === edgeId)) {
		return Result.err(new InvalidPlacementError({ reason: "Road already exists" }))
	}

	const [a, b] = EDGE_INTERSECTIONS[edgeId] ?? [-1, -1]
	if (a < 0) {
		return Result.err(new InvalidPlacementError({ reason: "Invalid edge" }))
	}

	if (!isPlayableIntersection(a) && !isPlayableIntersection(b)) {
		return Result.err(new InvalidPlacementError({ reason: "Invalid edge" }))
	}

	if (setup && setupIntersection !== undefined) {
		if (a !== setupIntersection && b !== setupIntersection) {
			return Result.err(new InvalidPlacementError({ reason: "Road must touch new settlement" }))
		}
		return Result.ok(undefined)
	}

	const touchesPlayer =
		hasPlayerBuilding(state, a, playerId) ||
		hasPlayerBuilding(state, b, playerId) ||
		hasPlayerRoadAtNode(state, a, playerId) ||
		hasPlayerRoadAtNode(state, b, playerId)

	if (!touchesPlayer) {
		return Result.err(new InvalidPlacementError({ reason: "Road must connect to your network" }))
	}

	return Result.ok(undefined)
}

export function listPlaceableRoadEdges(state: RoadPlacementState, playerId: string): number[] {
	const edges: number[] = []
	for (let edgeId = 0; edgeId < EDGE_COUNT; edgeId++) {
		if (Result.isOk(canPlaceRoad(state, edgeId, playerId, false))) edges.push(edgeId)
	}
	return edges
}

function hasPlayerBuilding(state: RoadPlacementState, node: number, playerId: string): boolean {
	return state.buildings.some(b => b.intersectionId === node && b.playerId === playerId)
}

function hasPlayerRoadAtNode(state: RoadPlacementState, node: number, playerId: string): boolean {
	for (const e of INTERSECTION_EDGES[node] ?? []) {
		if (state.roads.some(r => r.edgeId === e && r.playerId === playerId)) return true
	}
	return false
}

function isConnectedToPlayer(
	state: RoadPlacementState,
	intersectionId: number,
	playerId: string,
): boolean {
	if (state.buildings.length === 0) return true
	const visited = new Set<number>()
	const queue = [intersectionId]
	visited.add(intersectionId)

	while (queue.length > 0) {
		const node = queue.shift()!
		if (hasPlayerBuilding(state, node, playerId)) return true
		const edges = INTERSECTION_EDGES[node] ?? []
		for (const edgeId of edges) {
			if (!state.roads.some(r => r.edgeId === edgeId && r.playerId === playerId)) continue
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

export function productionForHex(terrain: Terrain): Resource | null {
	if (terrain === "desert") return null
	return TERRAIN_TO_RESOURCE[terrain]
}

export function intersectionsForHex(hexId: number): number[] {
	const result: number[] = []
	for (let i = 0; i < INTERSECTION_HEXES.length; i++) {
		if (INTERSECTION_HEXES[i]?.includes(hexId)) result.push(i)
	}
	return result
}

export type BuildingPlacementState = Pick<GameState, "buildings">

export function getPlayersOnHex(
	state: BuildingPlacementState,
	hexId: number,
): { playerId: string; amount: number }[] {
	const intersections = intersectionsForHex(hexId)
	const grants: { playerId: string; amount: number }[] = []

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
