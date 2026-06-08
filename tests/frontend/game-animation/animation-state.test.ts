import { describe, expect, it } from "bun:test"
import {
	flyProgress,
	flyTotalDurationMs,
	PRODUCTION_STAGGER_MS,
	productionSpawnOffset,
	RESOURCE_FLY_MS,
	type FlyingResource,
} from "@/frontend/game-animation/animation-state"

describe("production fly animation", () => {
	it("staggers fly progress by startDelayMs", () => {
		const fly: FlyingResource = {
			id: "fly-1",
			resource: "ore",
			fromX: 0,
			fromY: 0,
			toX: 10,
			toY: 10,
			startedAt: 1000,
			startDelayMs: PRODUCTION_STAGGER_MS,
			durationMs: RESOURCE_FLY_MS,
		}
		expect(flyProgress(1000 + PRODUCTION_STAGGER_MS - 1, fly)).toBe(0)
		expect(flyProgress(1000 + PRODUCTION_STAGGER_MS, fly)).toBe(0)
		expect(flyProgress(1000 + PRODUCTION_STAGGER_MS + RESOURCE_FLY_MS, fly)).toBe(1)
	})

	it("offsets multiple spawns on the same hex", () => {
		const a = productionSpawnOffset(0, 2)
		const b = productionSpawnOffset(1, 2)
		const distance = Math.hypot(a.x - b.x, a.y - b.y)
		expect(distance).toBeGreaterThan(0)
	})

	it("totals duration includes stagger delay", () => {
		const fly: FlyingResource = {
			id: "fly-2",
			resource: "lumber",
			fromX: 0,
			fromY: 0,
			toX: 0,
			toY: 0,
			startedAt: 0,
			startDelayMs: 200,
			durationMs: 1000,
		}
		expect(flyTotalDurationMs(fly)).toBe(1200)
	})
})
