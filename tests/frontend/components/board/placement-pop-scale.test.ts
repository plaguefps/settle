import { describe, expect } from "bun:test"
import { placementPopScale } from "@/frontend/components/board/placement-pop-scale"
import { it } from "../../../alchemy-test"

describe("placementPopScale", () => {
	it("never returns zero at the start of the animation", () => {
		expect(placementPopScale(0)).toBe(0.12)
	})

	it("reaches full scale at the end of the default duration", () => {
		expect(placementPopScale(320)).toBe(1)
	})

	it("overshoots past 1 mid-animation", () => {
		expect(placementPopScale(200)).toBeGreaterThan(1)
	})
})
