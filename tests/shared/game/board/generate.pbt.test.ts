import { describe, expect } from "bun:test"
import fc from "fast-check"
import { generateBoard, validateTerrainCounts } from "@/shared/game/board/generate"
import { HEX_COUNT, HEX_NEIGHBORS, PORT_SLOTS } from "@/shared/game/topology/hexes"
import { STANDARD_TERRAIN_COUNTS } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"

describe("generateBoard", () => {
	it("should be deterministic for the same seed", () => {
		fc.assert(
			fc.property(fc.integer(), seed => {
				// Arrange / Act
				const a = runResult(generateBoard(seed))
				const b = runResult(generateBoard(seed))

				// Assert
				expect(a.ok).toBe(true)
				expect(b.ok).toBe(true)
				if (!a.ok || !b.ok) return
				expect(a.value).toEqual(b.value)
			}),
		)
	})

	it("should always produce a board that passes terrain validation", () => {
		fc.assert(
			fc.property(fc.integer(), seed => {
				// Arrange / Act
				const result = runResult(generateBoard(seed))

				// Assert
				expect(result.ok).toBe(true)
				if (!result.ok) return
				const terrains = result.value.hexes.map(h => h.terrain)
				expect(validateTerrainCounts(terrains)).toBe(true)
				expect(terrains).toHaveLength(HEX_COUNT)
			}),
		)
	})

	it("should place the robber on the desert and leave desert without a number", () => {
		fc.assert(
			fc.property(fc.integer(), seed => {
				// Arrange / Act
				const result = runResult(generateBoard(seed))

				// Assert
				expect(result.ok).toBe(true)
				if (!result.ok) return
				const { hexes, robberHexId, ports } = result.value
				expect(hexes[robberHexId]?.terrain).toBe("desert")
				expect(hexes[robberHexId]?.number).toBeNull()
				expect(hexes.filter(h => h.terrain === "desert")).toHaveLength(
					STANDARD_TERRAIN_COUNTS.desert,
				)
				expect(ports).toHaveLength(PORT_SLOTS.length)
				expect(ports.filter(p => p.type === "special_2")).toHaveLength(5)
				expect(ports.filter(p => p.type === "generic_3")).toHaveLength(4)
			}),
		)
	})

	it("should never place adjacent hot numbers 6 and 8", () => {
		fc.assert(
			fc.property(fc.integer(), seed => {
				// Arrange / Act
				const result = runResult(generateBoard(seed))
				expect(result.ok).toBe(true)
				if (!result.ok) return

				const { hexes } = result.value
				const isHot = (n: number | null) => n === 6 || n === 8

				// Assert
				for (let i = 0; i < hexes.length; i++) {
					const a = hexes[i]?.number ?? null
					if (!isHot(a)) continue
					for (const j of HEX_NEIGHBORS[i] ?? []) {
						const b = hexes[j]?.number ?? null
						expect(isHot(b)).toBe(false)
					}
				}
				expect(hexes.every(h => (h.terrain === "desert") === (h.number === null))).toBe(true)
			}),
		)
	})
})

describe("validateTerrainCounts", () => {
	it("should accept only the standard multiset at HEX_COUNT length", () => {
		fc.assert(
			fc.property(fc.integer(), seed => {
				// Arrange
				const result = runResult(generateBoard(seed))
				if (!result.ok) return
				const terrains = result.value.hexes.map(h => h.terrain)

				// Act / Assert
				expect(validateTerrainCounts(terrains)).toBe(true)
				expect(validateTerrainCounts(terrains.slice(1))).toBe(false)
			}),
		)
	})
})
