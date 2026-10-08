import type { GameState, Road } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { computeRoadLength, createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { EDGE_INTERSECTIONS, INTERSECTION_EDGES } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

function withRoads(roads: Road[]): GameState {
	return {
		...createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings()),
		roads,
	}
}

function extendEdge(edgeId: number, count: number, visited: Set<number>): Road[] {
	const roads: Road[] = []
	let cur = edgeId
	visited.add(cur)
	roads.push({ edgeId: cur, playerId: uid("p1") })
	for (let i = 1; i < count; i++) {
		const [a, b] = EDGE_INTERSECTIONS[cur]!
		let nextEdge: number | null = null
		for (const node of [a, b]) {
			for (const e of INTERSECTION_EDGES[node] ?? []) {
				if (e !== cur && !visited.has(e)) {
					nextEdge = e
					break
				}
			}
			if (nextEdge !== null) break
		}
		if (nextEdge === null) break
		visited.add(nextEdge)
		roads.push({ edgeId: nextEdge, playerId: uid("p1") })
		cur = nextEdge
	}
	return roads
}

describe("computeRoadLength", () => {
	it("counts a closed loop as its full edge count", () => {
		const loop = [0, 1, 2, 3, 4, 5].map(edgeId => ({ edgeId, playerId: uid("p1") }))
		const state = withRoads(loop)
		expect(computeRoadLength(state, uid("p1"))).toBe(6)
	})

	it("counts a straight line of roads", () => {
		const visited = new Set<number>()
		const line = extendEdge(18, 8, visited)
		const state = withRoads(line)
		expect(line).toHaveLength(8)
		expect(computeRoadLength(state, uid("p1"))).toBe(8)
	})

	it("does not chain spokes at a junction", () => {
		const hub = INTERSECTION_EDGES.findIndex(edges => edges.length === 3)
		const edges = INTERSECTION_EDGES[hub]!
		const state = withRoads(edges.map(edgeId => ({ edgeId, playerId: uid("p1") })))
		expect(computeRoadLength(state, uid("p1"))).toBe(2)
	})

	it("uses the main line when a branch is shorter", () => {
		const visited = new Set<number>()
		const main = extendEdge(18, 6, visited)
		const midEdge = main[2]!.edgeId
		const [a, b] = EDGE_INTERSECTIONS[midEdge]!
		const hub =
			(INTERSECTION_EDGES[a]?.length ?? 0) === 3
				? a
				: (INTERSECTION_EDGES[b]?.length ?? 0) === 3
					? b
					: null
		expect(hub).not.toBeNull()
		const branchEdge = INTERSECTION_EDGES[hub!]!.find(e => !visited.has(e))
		expect(branchEdge).toBe(2)
		const branch = extendEdge(branchEdge!, 2, new Set(visited))
		const state = withRoads([...main, ...branch])
		expect(computeRoadLength(state, uid("p1"))).toBe(main.length)
	})
})
