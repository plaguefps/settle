import type { UserId } from "@/shared/types/ids"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import {
	canBuildRoad,
	canBuildSettlement,
	getPlayersOnHex,
	intersectionsForHex,
	isPlayableIntersection,
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
	listUpgradeableCityIntersections,
	productionForHex,
} from "@/shared/game/building/validators"
import {
	EDGE_COUNT,
	HEX_COUNT,
	INTERSECTION_COUNT,
	INTERSECTION_NEIGHBORS,
} from "@/shared/game/topology/hexes"
import { TERRAINS } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

type PlacementState = {
	roads: { edgeId: number; playerId: UserId }[]
	buildings: {
		intersectionId: number
		playerId: UserId
		kind: "city" | "settlement"
	}[]
}

const emptyState = (): PlacementState => ({ roads: [], buildings: [] })

const playableIntersectionArb = fc
	.integer({ min: 0, max: INTERSECTION_COUNT - 1 })
	.filter(isPlayableIntersection)

describe("isPlayableIntersection", () => {
	it("should only accept ids in range", () => {
		fc.assert(
			fc.property(fc.integer(), id => {
				// Arrange / Act
				const playable = isPlayableIntersection(id)

				// Assert
				if (id < 0 || id >= INTERSECTION_COUNT) expect(playable).toBe(false)
			}),
		)
	})
})

describe("canBuildSettlement", () => {
	it("should enforce the distance rule on an empty board in setup", () => {
		fc.assert(
			fc.property(playableIntersectionArb, playableIntersectionArb, (first, second) => {
				// Arrange
				const state: PlacementState = {
					roads: [],
					buildings: [{ intersectionId: first, playerId: uid("p1"), kind: "settlement" }],
				}
				const neighbors = new Set(INTERSECTION_NEIGHBORS[first] ?? [])

				// Act
				const allowed = canBuildSettlement(state, second, uid("p2"), true)

				// Assert
				if (second === first || neighbors.has(second)) expect(allowed).toBe(false)
				else expect(allowed).toBe(true)
			}),
		)
	})

	it("should match listBuildableSettlementIntersections exactly", () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(playableIntersectionArb, { minLength: 0, maxLength: 6 }),
				fc.boolean(),
				(picked, setup) => {
					// Arrange — place settlements with distance rule greedily
					const buildings: PlacementState["buildings"] = []
					for (const intersectionId of picked) {
						const candidate = {
							roads: [] as PlacementState["roads"],
							buildings,
						}
						if (canBuildSettlement(candidate, intersectionId, uid("p1"), true)) {
							buildings.push({
								intersectionId,
								playerId: uid("p1"),
								kind: "settlement",
							})
						}
					}
					const state: PlacementState = { roads: [], buildings }
					const playerId = uid("p1")

					// Act
					const listed = listBuildableSettlementIntersections(state, playerId, setup)

					// Assert
					for (let id = 0; id < INTERSECTION_COUNT; id++) {
						const can = canBuildSettlement(state, id, playerId, setup)
						expect(listed.includes(id)).toBe(can)
					}
				},
			),
		)
	})
})

describe("canBuildRoad", () => {
	it("should match listBuildableRoadEdges for playing placement", () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(playableIntersectionArb, { minLength: 1, maxLength: 4 }),
				fc.uniqueArray(fc.integer({ min: 0, max: EDGE_COUNT - 1 }), {
					minLength: 0,
					maxLength: 10,
				}),
				(settlements, edgeIds) => {
					// Arrange
					const playerId = uid("p1")
					const buildings = settlements.map(intersectionId => ({
						intersectionId,
						playerId,
						kind: "settlement" as const,
					}))
					const roads = edgeIds.map(edgeId => ({ edgeId, playerId }))
					const state: PlacementState = { roads, buildings }

					// Act
					const listed = listBuildableRoadEdges(state, playerId)

					// Assert
					for (let edgeId = 0; edgeId < EDGE_COUNT; edgeId++) {
						expect(listed.includes(edgeId)).toBe(canBuildRoad(state, edgeId, playerId, false))
					}
				},
			),
		)
	})

	it("should reject an already occupied edge", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: EDGE_COUNT - 1 }), edgeId => {
				// Arrange
				const state: PlacementState = {
					roads: [{ edgeId, playerId: uid("p1") }],
					buildings: [],
				}

				// Act / Assert
				expect(canBuildRoad(state, edgeId, uid("p2"), false)).toBe(false)
			}),
		)
	})
})

describe("listUpgradeableCityIntersections", () => {
	it("should list only the player's settlements", () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(playableIntersectionArb, { minLength: 0, maxLength: 5 }),
				fc.uniqueArray(playableIntersectionArb, { minLength: 0, maxLength: 3 }),
				(mine, theirs) => {
					// Arrange
					const buildings = [
						...mine.map(intersectionId => ({
							intersectionId,
							playerId: uid("p1"),
							kind: "settlement" as const,
						})),
						...theirs
							.filter(id => !mine.includes(id))
							.map(intersectionId => ({
								intersectionId,
								playerId: uid("p2"),
								kind: "settlement" as const,
							})),
					]
					const state: PlacementState = { roads: [], buildings }

					// Act
					const listed = listUpgradeableCityIntersections(state, uid("p1"))

					// Assert
					expect([...listed].sort((a, b) => a - b)).toEqual([...mine].sort((a, b) => a - b))
				},
			),
		)
	})
})

describe("getPlayersOnHex", () => {
	it("should count settlements as 1 and cities as 2 on touching intersections", () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 0, max: HEX_COUNT - 1 }),
				fc.array(fc.constantFrom("settlement" as const, "city" as const), {
					minLength: 0,
					maxLength: 6,
				}),
				(hexId, kinds) => {
					// Arrange
					const ints = intersectionsForHex(hexId)
					const buildings = kinds.slice(0, ints.length).map((kind, i) => ({
						intersectionId: ints[i]!,
						playerId: uid("p1"),
						kind,
					}))
					const expected = buildings.reduce((sum, b) => sum + (b.kind === "settlement" ? 1 : 2), 0)

					// Act
					const grants = getPlayersOnHex({ buildings }, hexId)
					const total = grants.reduce((sum, g) => sum + g.amount, 0)

					// Assert
					expect(total).toBe(expected)
				},
			),
		)
	})
})

describe("productionForHex", () => {
	it("should return null only for desert", () => {
		fc.assert(
			fc.property(fc.constantFrom(...TERRAINS), terrain => {
				// Arrange / Act
				const resource = productionForHex(terrain)

				// Assert
				if (terrain === "desert") expect(resource).toBeNull()
				else expect(resource).not.toBeNull()
			}),
		)
	})
})

describe("list helpers on empty board", () => {
	it("should list every playable intersection for setup settlements", () => {
		// Arrange
		const state = emptyState()

		// Act
		const listed = listBuildableSettlementIntersections(state, uid("p1"), true)

		// Assert
		for (const id of listed) {
			expect(isPlayableIntersection(id)).toBe(true)
			expect(canBuildSettlement(state, id, uid("p1"), true)).toBe(true)
		}
	})
})
