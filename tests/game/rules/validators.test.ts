import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { describe, expect, it } from "vitest"
import { canPlaceSettlement, listPlaceableSettlementIntersections } from "@/game/rules/validators"
import {
	COASTAL_INTERSECTIONS,
	INTERSECTION_HEXES,
	WATER_TIP_INTERSECTIONS,
} from "@/game/topology/hexes"

function emptyPlacementState(): Pick<GameState, "buildings" | "roads"> {
	return { buildings: [], roads: [] }
}

describe("canPlaceSettlement", () => {
	it("rejects water-tip intersections that touch only one edge hex", () => {
		const state = emptyPlacementState()
		for (const intersectionId of WATER_TIP_INTERSECTIONS) {
			expect(INTERSECTION_HEXES[intersectionId]).toHaveLength(1)
			const result = canPlaceSettlement(state, intersectionId, "p1", true)
			expect(Result.isError(result)).toBe(true)
			if (!Result.isError(result)) throw new Error("expected error")
			expect(result.error.reason).toBe("Invalid intersection")
		}
	})

	it("allows coastal intersections where two edge hexes meet", () => {
		const state = emptyPlacementState()
		for (const intersectionId of COASTAL_INTERSECTIONS) {
			expect(INTERSECTION_HEXES[intersectionId]).toHaveLength(2)
			const result = canPlaceSettlement(state, intersectionId, "p1", true)
			expect(Result.isOk(result)).toBe(true)
		}
	})

	it("lists only playable intersections for setup", () => {
		const state = emptyPlacementState()
		const placeable = listPlaceableSettlementIntersections(state, "p1", true)
		for (const intersectionId of placeable) {
			expect(WATER_TIP_INTERSECTIONS).not.toContain(intersectionId)
		}
		expect(placeable).toEqual(expect.arrayContaining(COASTAL_INTERSECTIONS.slice(0, 3)))
	})
})
