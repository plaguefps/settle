import { describe, expect, it } from "vitest"
import { DICE_SUM_OUTCOMES, rollDie, rollTwoDice } from "@/game/dice"

describe("rollDie", () => {
	it("returns integers in 1..6", () => {
		for (let i = 0; i < 500; i++) {
			const v = rollDie()
			expect(v).toBeGreaterThanOrEqual(1)
			expect(v).toBeLessThanOrEqual(6)
			expect(Number.isInteger(v)).toBe(true)
		}
	})
})

describe("rollTwoDice sum distribution", () => {
	it("matches the Catan bell curve over many rolls", () => {
		const counts: Record<number, number> = {}
		for (let sum = 2; sum <= 12; sum++) counts[sum] = 0

		const trials = 60_000
		for (let i = 0; i < trials; i++) {
			const [a, b] = rollTwoDice()
			counts[a + b]! += 1
		}

		const totalOutcomes = Object.values(DICE_SUM_OUTCOMES).reduce((a, b) => a + b, 0)
		expect(totalOutcomes).toBe(36)

		for (let sum = 2; sum <= 12; sum++) {
			const expected = DICE_SUM_OUTCOMES[sum]! / totalOutcomes
			const observed = counts[sum]! / trials
			// Allow ~20% relative tolerance — enough to catch inverted/uniform bugs, stable in CI.
			expect(observed).toBeGreaterThan(expected * 0.8)
			expect(observed).toBeLessThan(expected * 1.2)
		}
	})

	it("does not favor rare totals over common ones (sanity check)", () => {
		const counts: Record<number, number> = {}
		for (let sum = 2; sum <= 12; sum++) counts[sum] = 0

		const trials = 30_000
		for (let i = 0; i < trials; i++) {
			const [a, b] = rollTwoDice()
			counts[a + b]! += 1
		}

		expect(counts[10]!).toBeGreaterThan(counts[2]!)
		expect(counts[10]!).toBeGreaterThan(counts[12]!)
		expect(counts[3]!).toBeGreaterThan(counts[2]!)
	})
})
