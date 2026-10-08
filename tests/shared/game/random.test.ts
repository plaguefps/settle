import { describe, expect } from "bun:test"
import { createRng, shuffle } from "@/shared/game/random"
import { it } from "../../alchemy-test"

describe("random", () => {
	it("createRng is deterministic for the same seed", () => {
		const rngA = createRng(42)
		const rngB = createRng(42)
		expect(rngA()).toBe(rngB())
		expect(rngA()).toBe(rngB())
	})

	it("shuffle preserves elements and length", () => {
		const input = [1, 2, 3, 4, 5]
		const shuffled = shuffle(input, createRng(99))
		expect(shuffled).toHaveLength(input.length)
		expect([...shuffled].sort((a, b) => a - b)).toEqual([...input].sort((a, b) => a - b))
		expect(input).toEqual([1, 2, 3, 4, 5])
	})
})
