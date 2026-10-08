import { describe, expect } from "bun:test"
import { generateBoard, validateNumbers, validateTerrainCounts } from "@/shared/game/board/generate"
import {
	COASTAL_INTERSECTIONS,
	WATER_TIP_INTERSECTIONS,
	EDGE_COUNT,
	EDGE_INTERSECTIONS,
	HEX_COUNT,
	HEX_COORDS,
	HEX_NEIGHBORS,
	hexCenter,
	INTERSECTION_COUNT,
	INTERSECTION_EDGES,
	INTERSECTION_HEXES,
	INTERSECTION_POSITIONS,
	PORT_SLOTS,
} from "@/shared/game/topology/hexes"
import { STANDARD_TERRAIN_COUNTS, type Terrain } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"

function expectStandardTerrainCounts(terrains: Terrain[]) {
	expect(terrains.filter(t => t === "forest")).toHaveLength(STANDARD_TERRAIN_COUNTS.forest)
	expect(terrains.filter(t => t === "hills")).toHaveLength(STANDARD_TERRAIN_COUNTS.hills)
	expect(terrains.filter(t => t === "pasture")).toHaveLength(STANDARD_TERRAIN_COUNTS.pasture)
	expect(terrains.filter(t => t === "fields")).toHaveLength(STANDARD_TERRAIN_COUNTS.fields)
	expect(terrains.filter(t => t === "mountains")).toHaveLength(STANDARD_TERRAIN_COUNTS.mountains)
	expect(terrains.filter(t => t === "desert")).toHaveLength(STANDARD_TERRAIN_COUNTS.desert)
	expect(validateTerrainCounts(terrains)).toBe(true)
}

describe("generateBoard", () => {
	it("uses the standard Catan terrain distribution", () => {
		expect(STANDARD_TERRAIN_COUNTS).toEqual({
			forest: 4,
			hills: 3,
			pasture: 4,
			fields: 4,
			mountains: 3,
			desert: 1,
		})
	})

	it("generates a valid random board", () => {
		const result = runResult(generateBoard(42))
		expect(result.ok).toBe(true)
		if (!result.ok) return

		const board = result.value
		expect(board.hexes).toHaveLength(HEX_COUNT)
		expect(board.ports).toHaveLength(9)

		const terrains = board.hexes.map(h => h.terrain)
		expectStandardTerrainCounts(terrains)

		const numbers = board.hexes.map(h => h.number)
		expect(numbers.filter(n => n === null)).toHaveLength(1)
		expect(validateNumbers(numbers)).toBe(true)

		for (let i = 0; i < HEX_COUNT; i++) {
			const a = numbers[i]
			if (a === null) continue
			for (const j of HEX_NEIGHBORS[i]!) {
				const b = numbers[j]
				if (b === null) continue
				if ((a === 6 || a === 8) && (b === 6 || b === 8)) {
					throw new Error(`hot numbers ${a} and ${b} adjacent at ${i} and ${j}`)
				}
			}
		}

		const specialPorts = board.ports.filter(p => p.type === "special_2")
		const genericPorts = board.ports.filter(p => p.type === "generic_3")
		expect(specialPorts).toHaveLength(5)
		expect(genericPorts).toHaveLength(4)
	})

	it("generates boards with standard terrain counts for varied seeds", () => {
		for (const seed of [1, 42, 12345, 999_999]) {
			const result = runResult(generateBoard(seed))
			expect(result.ok).toBe(true)
			if (!result.ok) continue
			expectStandardTerrainCounts(result.value.hexes.map(h => h.terrain))
		}
	})

	it("never places adjacent hot numbers (6 or 8) for many seeds", () => {
		for (let seed = 0; seed < 500; seed++) {
			const result = runResult(generateBoard(seed))
			expect(result.ok).toBe(true)
			if (!result.ok) continue
			const numbers = result.value.hexes.map(h => h.number)
			expect(validateNumbers(numbers)).toBe(true)
		}
	})

	it("rejects layouts with adjacent hot numbers", () => {
		const hotAdjacent = Array<number | null>(HEX_COUNT).fill(5)
		hotAdjacent[0] = 6
		hotAdjacent[HEX_NEIGHBORS[0]![0]!] = 8
		expect(validateNumbers(hotAdjacent)).toBe(false)

		const sixesAdjacent = Array<number | null>(HEX_COUNT).fill(5)
		sixesAdjacent[0] = 6
		sixesAdjacent[HEX_NEIGHBORS[0]![0]!] = 6
		expect(validateNumbers(sixesAdjacent)).toBe(false)
	})
})

describe("topology", () => {
	it("centers each hex row on the board", () => {
		const hexSize = 50
		const rowCenters = new Map<number, number[]>()
		for (let hexId = 0; hexId < HEX_COUNT; hexId++) {
			const { r } = HEX_COORDS[hexId]!
			const { x } = hexCenter(hexId, hexSize)
			if (!rowCenters.has(r)) rowCenters.set(r, [])
			rowCenters.get(r)!.push(x)
		}
		for (const xs of rowCenters.values()) {
			const min = Math.min(...xs)
			const max = Math.max(...xs)
			expect((min + max) / 2).toBeCloseTo(0, 5)
		}
	})

	it("has consistent intersection and edge graph", () => {
		expect(INTERSECTION_COUNT).toBe(54)
		expect(EDGE_COUNT).toBe(72)
	})

	it("has no duplicate intersection positions", () => {
		const seen = new Set<string>()
		for (const pos of INTERSECTION_POSITIONS) {
			const key = `${pos.x.toFixed(6)},${pos.y.toFixed(6)}`
			expect(seen.has(key)).toBe(false)
			seen.add(key)
		}
	})

	it("gives every 3-hex intersection at least two edges", () => {
		for (let i = 0; i < INTERSECTION_HEXES.length; i++) {
			const hexCount = INTERSECTION_HEXES[i]!.length
			if (hexCount !== 3) continue
			const edgeCount = INTERSECTION_EDGES[i]!.length
			expect(edgeCount).toBeGreaterThanOrEqual(2)
		}
	})

	it("gives every coastal intersection three road edges", () => {
		for (let i = 0; i < INTERSECTION_HEXES.length; i++) {
			if (INTERSECTION_HEXES[i]!.length !== 2) continue
			expect(INTERSECTION_EDGES[i]!.length).toBe(3)
		}
	})

	it("only has road edges along hex sides (no face shortcuts)", () => {
		const hexSize = 1
		const perimeterKeys = new Set<string>()
		for (let hexId = 0; hexId < HEX_COUNT; hexId++) {
			const corners = Array.from({ length: 6 }, (_, cornerIndex) => {
				const center = hexCenter(hexId, hexSize)
				const angle = ((60 * cornerIndex - 30) * Math.PI) / 180
				return {
					x: center.x + hexSize * Math.cos(angle),
					y: center.y + hexSize * Math.sin(angle),
				}
			})
			const findId = (pos: { x: number; y: number }) => {
				for (let i = 0; i < INTERSECTION_POSITIONS.length; i++) {
					const p = INTERSECTION_POSITIONS[i]!
					if (Math.hypot(p.x - pos.x, p.y - pos.y) < 1e-4) return i
				}
				return -1
			}
			for (let c = 0; c < 6; c++) {
				const a = findId(corners[c]!)
				const b = findId(corners[(c + 1) % 6]!)
				if (a < 0 || b < 0) continue
				perimeterKeys.add(a < b ? `${a}:${b}` : `${b}:${a}`)
			}
		}
		for (let edgeId = 0; edgeId < EDGE_COUNT; edgeId++) {
			const [a, b] = EDGE_INTERSECTIONS[edgeId]!
			const key = a < b ? `${a}:${b}` : `${b}:${a}`
			expect(perimeterKeys.has(key)).toBe(true)
			const pa = INTERSECTION_POSITIONS[a]!
			const pb = INTERSECTION_POSITIONS[b]!
			expect(Math.hypot(pa.x - pb.x, pa.y - pb.y)).toBeCloseTo(1, 5)
		}
	})

	it("gives every 3-hex intersection three road edges", () => {
		for (let i = 0; i < INTERSECTION_HEXES.length; i++) {
			if (INTERSECTION_HEXES[i]!.length !== 3) continue
			expect(INTERSECTION_EDGES[i]!.length).toBe(3)
		}
	})

	it("marks eighteen water-tip intersections on single edge hexes", () => {
		expect(WATER_TIP_INTERSECTIONS).toHaveLength(18)
		for (const id of WATER_TIP_INTERSECTIONS) {
			expect(INTERSECTION_HEXES[id]).toHaveLength(1)
		}
	})

	it("defines nine fixed harbor vertex pairs on the coast", () => {
		expect(COASTAL_INTERSECTIONS).toHaveLength(12)
		expect(PORT_SLOTS).toHaveLength(9)

		const expectedPairs: [number, number][] = [
			[5, 4],
			[9, 6],
			[11, 22],
			[16, 17],
			[35, 36],
			[26, 40],
			[45, 46],
			[48, 49],
			[51, 50],
		]
		for (let i = 0; i < PORT_SLOTS.length; i++) {
			expect([...PORT_SLOTS[i]!.intersectionIds]).toEqual(expectedPairs[i]!)
		}

		const result = runResult(generateBoard(42))
		expect(result.ok).toBe(true)
		if (!result.ok) return
		for (let i = 0; i < 9; i++) {
			expect([...result.value.ports[i]!.intersectionIds]).toEqual(expectedPairs[i]!)
		}
	})
})
