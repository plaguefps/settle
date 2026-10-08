import { describe, expect } from "bun:test"
import { rollDie, rollDice } from "@/shared/game/dice"
import { it } from "../../alchemy-test"

/** Ways to roll each sum on two fair d6 (36 equiprobable outcomes) — used only to spot broken RNG in tests. */
const FAIR_TWO_D6_SUM_COUNTS: Record<number, number> = {
	2: 1,
	3: 2,
	4: 3,
	5: 4,
	6: 5,
	7: 6,
	8: 5,
	9: 4,
	10: 3,
	11: 2,
	12: 1,
}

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

describe("rollDice", () => {
	it("does not apply weighting — each face remains equiprobable", () => {
		const faceCounts = [0, 0, 0, 0, 0, 0]
		const trials = 12_000
		for (let i = 0; i < trials; i++) {
			const [a, b] = rollDice()
			faceCounts[a - 1]! += 1
			faceCounts[b - 1]! += 1
		}
		const expectedPerFace = (trials * 2) / 6
		for (const count of faceCounts) {
			expect(count / expectedPerFace).toBeGreaterThan(0.85)
			expect(count / expectedPerFace).toBeLessThan(1.15)
		}
	})

	it("regression: broken RNG tends toward inverted or flat sum distributions", () => {
		const counts: Record<number, number> = {}
		for (let sum = 2; sum <= 12; sum++) counts[sum] = 0

		const trials = 60_000
		for (let i = 0; i < trials; i++) {
			const [a, b] = rollDice()
			counts[a + b]! += 1
		}

		const totalOutcomes = Object.values(FAIR_TWO_D6_SUM_COUNTS).reduce((a, b) => a + b, 0)
		expect(totalOutcomes).toBe(36)

		for (let sum = 2; sum <= 12; sum++) {
			const expected = FAIR_TWO_D6_SUM_COUNTS[sum]! / totalOutcomes
			const observed = counts[sum]! / trials
			expect(observed).toBeGreaterThan(expected * 0.8)
			expect(observed).toBeLessThan(expected * 1.2)
		}

		// Inverted-bug signature from the original report: 10 should not lose to 2.
		expect(counts[10]!).toBeGreaterThan(counts[2]!)
	})
})
