import { describe, expect, it } from "vitest"
import { Result } from "better-result"
import { generateBoard, validateNumbers } from "@/game/board/generate"
import { HEX_COUNT, HEX_NEIGHBORS, INTERSECTION_COUNT, EDGE_COUNT } from "@/game/topology/hexes"

describe("generateBoard", () => {
	it("generates a valid standard board", () => {
		const result = generateBoard("standard_spiral", 42)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return

		const board = result.value
		expect(board.hexes).toHaveLength(HEX_COUNT)
		expect(board.ports).toHaveLength(9)

		const terrains = board.hexes.map((h) => h.terrain)
		expect(terrains.filter((t) => t === "forest")).toHaveLength(4)
		expect(terrains.filter((t) => t === "pasture")).toHaveLength(4)
		expect(terrains.filter((t) => t === "fields")).toHaveLength(4)
		expect(terrains.filter((t) => t === "hills")).toHaveLength(3)
		expect(terrains.filter((t) => t === "mountains")).toHaveLength(3)
		expect(terrains.filter((t) => t === "desert")).toHaveLength(1)

		const numbers = board.hexes.map((h) => h.number)
		expect(numbers.filter((n) => n === null)).toHaveLength(1)
		expect(validateNumbers(numbers)).toBe(true)

		for (let i = 0; i < HEX_COUNT; i++) {
			const a = numbers[i]
			if (a === null) continue
			for (const j of HEX_NEIGHBORS[i]!) {
				const b = numbers[j]
				if (b === null) continue
				if ((a === 6 && b === 8) || (a === 8 && b === 6)) {
					throw new Error(`6 and 8 adjacent at ${i} and ${j}`)
				}
			}
		}

		const specialPorts = board.ports.filter((p) => p.type === "special_2")
		const genericPorts = board.ports.filter((p) => p.type === "generic_3")
		expect(specialPorts).toHaveLength(5)
		expect(genericPorts).toHaveLength(4)
	})

	it("generates random boards", () => {
		const result = generateBoard("random", 12345)
		expect(Result.isOk(result)).toBe(true)
	})
})

describe("topology", () => {
	it("has consistent intersection and edge graph", () => {
		expect(INTERSECTION_COUNT).toBe(58)
		expect(EDGE_COUNT).toBe(77)
	})
})
