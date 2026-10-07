import { describe, expect } from "bun:test"
import fc from "fast-check"
import { createRng, shuffle } from "@/shared/game/random"
import { it } from "../../alchemy-test"

describe("createRng", () => {
	it("should always produce floats in [0, 1)", () => {
		fc.assert(
			fc.property(fc.integer(), fc.nat({ max: 50 }), (seed, draws) => {
				// Arrange
				const rng = createRng(seed)

				// Act / Assert
				for (let i = 0; i < draws; i++) {
					const value = rng()
					expect(value).toBeGreaterThanOrEqual(0)
					expect(value).toBeLessThan(1)
				}
			}),
		)
	})

	it("should be deterministic for the same seed", () => {
		fc.assert(
			fc.property(fc.integer(), fc.nat({ max: 30 }), (seed, draws) => {
				// Arrange
				const a = createRng(seed)
				const b = createRng(seed)

				// Act / Assert
				for (let i = 0; i < draws; i++) {
					expect(a()).toBe(b())
				}
			}),
		)
	})
})

describe("shuffle", () => {
	it("should be a permutation of the input", () => {
		fc.assert(
			fc.property(fc.array(fc.integer()), fc.integer(), (input, seed) => {
				// Arrange
				const snapshot = [...input]

				// Act
				const shuffled = shuffle(input, createRng(seed))

				// Assert
				expect(shuffled).toHaveLength(input.length)
				expect([...shuffled].sort((a, b) => a - b)).toEqual([...input].sort((a, b) => a - b))
				expect(input).toEqual(snapshot)
			}),
		)
	})

	it("should preserve duplicate multiset counts", () => {
		fc.assert(
			fc.property(fc.array(fc.constantFrom(1, 2, 2, 3, 3, 3)), fc.integer(), (input, seed) => {
				// Arrange / Act
				const shuffled = shuffle(input, createRng(seed))

				// Assert
				const count = (arr: number[], v: number) => arr.filter(x => x === v).length
				for (const v of [1, 2, 3]) {
					expect(count(shuffled, v)).toBe(count(input, v))
				}
			}),
		)
	})

	it("should return the same array for empty and singleton inputs", () => {
		fc.assert(
			fc.property(fc.integer(), fc.option(fc.integer(), { nil: undefined }), (seed, only) => {
				// Arrange
				const input = only === undefined ? [] : [only]

				// Act
				const shuffled = shuffle(input, createRng(seed))

				// Assert
				expect(shuffled).toEqual(input)
			}),
		)
	})
})
