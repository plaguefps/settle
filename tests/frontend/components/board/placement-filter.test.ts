import { describe, expect } from "bun:test"
import { matchesPlacementFilter } from "@/frontend/components/board/placement-filter"
import { it } from "../../../alchemy-test"

describe("matchesPlacementFilter", () => {
	it("allows all keys when filter is undefined", () => {
		expect(matchesPlacementFilter("road:1", undefined)).toBe(true)
	})

	it("skips keys in skipPlacementKeys", () => {
		const skip = new Set(["road:1"])
		expect(matchesPlacementFilter("road:1", { skipPlacementKeys: skip })).toBe(false)
		expect(matchesPlacementFilter("road:2", { skipPlacementKeys: skip })).toBe(true)
	})

	it("only draws keys in onlyPlacementKeys", () => {
		const only = new Set(["settlement:3"])
		expect(matchesPlacementFilter("settlement:3", { onlyPlacementKeys: only })).toBe(true)
		expect(matchesPlacementFilter("road:1", { onlyPlacementKeys: only })).toBe(false)
	})
})
