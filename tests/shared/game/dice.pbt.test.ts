import { describe, expect } from "bun:test"
import fc from "fast-check"
import { rollDice, rollDie } from "@/shared/game/dice"
import { it } from "../../alchemy-test"

describe("rollDie", () => {
	it("should always return an integer in [1, sides]", () => {
		fc.assert(
			fc.property(fc.integer({ min: 1, max: 20 }), sides => {
				// Arrange / Act
				const face = rollDie(sides)

				// Assert
				expect(Number.isInteger(face)).toBe(true)
				expect(face).toBeGreaterThanOrEqual(1)
				expect(face).toBeLessThanOrEqual(sides)
			}),
			{ numRuns: 200 },
		)
	})

	it("should reject non-positive or non-integer sides", () => {
		fc.assert(
			fc.property(
				fc.oneof(fc.integer({ max: 0 }), fc.double({ min: 0.1, max: 10, noInteger: true })),
				sides => {
					// Arrange / Act / Assert
					expect(() => rollDie(sides)).toThrow(RangeError)
				},
			),
		)
	})
})

describe("rollDice", () => {
	it("should always return two faces in [1, 6]", () => {
		fc.assert(
			fc.property(fc.constant(null), () => {
				// Arrange / Act
				const [a, b] = rollDice()

				// Assert
				expect(a).toBeGreaterThanOrEqual(1)
				expect(a).toBeLessThanOrEqual(6)
				expect(b).toBeGreaterThanOrEqual(1)
				expect(b).toBeLessThanOrEqual(6)
			}),
			{ numRuns: 100 },
		)
	})
})
