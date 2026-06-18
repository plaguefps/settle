import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import {
	canBuildSettlement,
	listBuildableSettlementIntersections,
	listUpgradeableCityIntersections,
} from "@/shared/game/building/validators"
import {
	COASTAL_INTERSECTIONS,
	INTERSECTION_COUNT,
	INTERSECTION_HEXES,
	WATER_TIP_INTERSECTIONS,
} from "@/shared/game/topology/hexes"
import { asPlayerId, asUserId } from "../../../helpers/test-ids"

function emptyPlacementState(): Pick<GameState, "buildings" | "roads"> {
	return { buildings: [], roads: [] }
}

describe("canBuildSettlement", () => {
	it("allows water-tip intersections at every hex corner facing water", () => {
		const state = emptyPlacementState()
		for (const intersectionId of WATER_TIP_INTERSECTIONS) {
			expect(INTERSECTION_HEXES[intersectionId]).toHaveLength(1)
			const result = canBuildSettlement(state, intersectionId, asUserId("p1"), true)
			expect(result).toBe(true)
		}
	})

	it("allows coastal intersections where two edge hexes meet", () => {
		const state = emptyPlacementState()
		for (const intersectionId of COASTAL_INTERSECTIONS) {
			expect(INTERSECTION_HEXES[intersectionId]).toHaveLength(2)
			const result = canBuildSettlement(state, intersectionId, asUserId("p1"), true)
			expect(result).toBe(true)
		}
	})

	it("lists every land hex corner for setup", () => {
		const state = emptyPlacementState()
		const placeable = listBuildableSettlementIntersections(state, asUserId("p1"), true)
		expect(placeable).toHaveLength(INTERSECTION_COUNT)
		expect(placeable).toEqual(expect.arrayContaining(WATER_TIP_INTERSECTIONS.slice(0, 3)))
	})
})

describe("listUpgradeableCityIntersections", () => {
	it("returns only the player's settlements", () => {
		const state = {
			roads: [],
			buildings: [
				{ intersectionId: 3, playerId: asPlayerId("p1"), kind: "settlement" as const },
				{ intersectionId: 7, playerId: asPlayerId("p2"), kind: "settlement" as const },
				{ intersectionId: 11, playerId: asPlayerId("p1"), kind: "city" as const },
			],
		}
		expect(listUpgradeableCityIntersections(state, asUserId("p1"))).toEqual([3])
	})
})
