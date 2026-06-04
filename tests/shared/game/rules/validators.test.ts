import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import {
	canBuildSettlement,
	listBuildableSettlementIntersections,
} from "@/shared/game/building/validators"
import {
	COASTAL_INTERSECTIONS,
	INTERSECTION_COUNT,
	INTERSECTION_HEXES,
	WATER_TIP_INTERSECTIONS,
} from "@/shared/game/topology/hexes"

function emptyPlacementState(): Pick<GameState, "buildings" | "roads"> {
	return { buildings: [], roads: [] }
}

describe("canBuildSettlement", () => {
	it("allows water-tip intersections at every hex corner facing water", () => {
		const state = emptyPlacementState()
		for (const intersectionId of WATER_TIP_INTERSECTIONS) {
			expect(INTERSECTION_HEXES[intersectionId]).toHaveLength(1)
			const result = canBuildSettlement(state, intersectionId, "p1", true)
			expect(result).toBe(true)
		}
	})

	it("allows coastal intersections where two edge hexes meet", () => {
		const state = emptyPlacementState()
		for (const intersectionId of COASTAL_INTERSECTIONS) {
			expect(INTERSECTION_HEXES[intersectionId]).toHaveLength(2)
			const result = canBuildSettlement(state, intersectionId, "p1", true)
			expect(result).toBe(true)
		}
	})

	it("lists every land hex corner for setup", () => {
		const state = emptyPlacementState()
		const placeable = listBuildableSettlementIntersections(state, "p1", true)
		expect(placeable).toHaveLength(INTERSECTION_COUNT)
		expect(placeable).toEqual(expect.arrayContaining(WATER_TIP_INTERSECTIONS.slice(0, 3)))
	})
})
