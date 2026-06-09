import { describe, expect, it } from "bun:test"
import {
	PLACEMENT_POP_MIN_VISIBLE_SCALE,
	placementPopScale,
} from "@/frontend/components/board/placement-pop-scale"

describe("placementPopScale", () => {
	it("never returns zero at the start of the animation", () => {
		expect(placementPopScale(0)).toBe(PLACEMENT_POP_MIN_VISIBLE_SCALE)
		expect(placementPopScale(0)).toBeGreaterThan(0)
	})

	it("reaches full scale at the end of the default duration", () => {
		expect(placementPopScale(320)).toBe(1)
	})

	it("overshoots past 1 mid-animation", () => {
		expect(placementPopScale(200)).toBeGreaterThan(1)
	})
})
