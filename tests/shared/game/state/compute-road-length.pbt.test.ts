import type { GameState, Road } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { computeRoadLength, createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { EDGE_COUNT, EDGE_INTERSECTIONS, INTERSECTION_EDGES } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

function withRoads(roads: Road[]): GameState {
	return {
		...createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings()),
		roads,
	}
}

const edgeIdArb = fc.integer({ min: 0, max: EDGE_COUNT - 1 })

const playerRoadSetArb: fc.Arbitrary<number[]> = fc
	.uniqueArray(edgeIdArb, { minLength: 0, maxLength: 20 })
	.map(ids => [...ids].sort((a, b) => a - b))

describe("computeRoadLength", () => {
	it("should always be between 0 and the player's road count", () => {
		fc.assert(
			fc.property(playerRoadSetArb, edgeIds => {
				// Arrange
				const roads = edgeIds.map(edgeId => ({ edgeId, playerId: uid("p1") }))
				const state = withRoads(roads)

				// Act
				const length = computeRoadLength(state, uid("p1"))

				// Assert
				expect(length).toBeGreaterThanOrEqual(0)
				expect(length).toBeLessThanOrEqual(edgeIds.length)
			}),
		)
	})

	it("should ignore opponent roads when scoring a player", () => {
		fc.assert(
			fc.property(playerRoadSetArb, playerRoadSetArb, (mine, theirs) => {
				// Arrange
				const roads: Road[] = [
					...mine.map(edgeId => ({ edgeId, playerId: uid("p1") })),
					...theirs.map(edgeId => ({ edgeId, playerId: uid("p2") })),
				]
				const state = withRoads(roads)

				// Act / Assert
				expect(computeRoadLength(state, uid("p1"))).toBe(
					computeRoadLength(
						withRoads(mine.map(edgeId => ({ edgeId, playerId: uid("p1") }))),
						uid("p1"),
					),
				)
			}),
		)
	})

	it("should never decrease when an extra player road is added", () => {
		fc.assert(
			fc.property(playerRoadSetArb, edgeIdArb, (edgeIds, extra) => {
				// Arrange
				const beforeRoads = edgeIds.map(edgeId => ({ edgeId, playerId: uid("p1") }))
				const before = computeRoadLength(withRoads(beforeRoads), uid("p1"))
				if (edgeIds.includes(extra)) {
					expect(before).toBe(computeRoadLength(withRoads(beforeRoads), uid("p1")))
					return
				}
				const afterRoads = [...beforeRoads, { edgeId: extra, playerId: uid("p1") }]

				// Act
				const after = computeRoadLength(withRoads(afterRoads), uid("p1"))

				// Assert
				expect(after).toBeGreaterThanOrEqual(before)
			}),
		)
	})

	it("should equal the length of any simple path of player roads", () => {
		fc.assert(
			fc.property(edgeIdArb, fc.integer({ min: 1, max: 8 }), (start, targetLen) => {
				// Arrange — walk a simple path, always extending from the frontier node
				const visited = new Set<number>([start])
				const path: number[] = [start]
				let [, frontier] = EDGE_INTERSECTIONS[start] ?? [-1, -1]
				for (let i = 1; i < targetLen; i++) {
					let nextEdge: number | null = null
					let nextFrontier = -1
					for (const e of INTERSECTION_EDGES[frontier] ?? []) {
						if (visited.has(e)) continue
						const [a, b] = EDGE_INTERSECTIONS[e] ?? [-1, -1]
						nextEdge = e
						nextFrontier = a === frontier ? b : a
						break
					}
					if (nextEdge === null) break
					visited.add(nextEdge)
					path.push(nextEdge)
					frontier = nextFrontier
				}
				const roads = path.map(edgeId => ({ edgeId, playerId: uid("p1") }))

				// Act
				const length = computeRoadLength(withRoads(roads), uid("p1"))

				// Assert
				expect(length).toBe(path.length)
				expect(length).toBeLessThanOrEqual(path.length)
			}),
		)
	})
})
