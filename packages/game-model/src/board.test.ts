import type { Rotation } from "./index"
import { Array, Effect, Option, Random, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { Board, createBaseBoard } from "./index"

const rotations: readonly Rotation[] = [0, 1, 2, 3, 4, 5]

const expectedPath = [
	[0, -2],
	[-1, -1],
	[-2, 0],
	[-2, 1],
	[-2, 2],
	[-1, 2],
	[0, 2],
	[1, 1],
	[2, 0],
	[2, -1],
	[2, -2],
	[1, -2],
	[0, -1],
	[-1, 0],
	[-1, 1],
	[0, 1],
	[1, 0],
	[1, -1],
	[0, 0],
]

const numbers = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11]

const board = createBaseBoard({ seed: 2025 })

describe("base board topology", () => {
	it("has shared integer identities and exact base counts", () => {
		expect(board.hexes).toHaveLength(19)
		expect(board.vertices).toHaveLength(54)
		expect(board.edges).toHaveLength(72)
		expect(board.coast).toHaveLength(30)

		for (const rows of [board.hexes, board.vertices, board.edges]) {
			expect(new Set(Array.map(rows, row => row.id)).size).toBe(rows.length)
		}

		for (const vertex of board.vertices) {
			expect(Number.isInteger(vertex.point.x) && Number.isInteger(vertex.point.y)).toBe(true)
			expect([2, 3]).toContain(vertex.edges.length)
		}
	})
	it("has reciprocal incidence and neighbor relationships", () => {
		for (const hex of board.hexes) {
			expect(hex.vertices).toHaveLength(6)
			expect(hex.edges).toHaveLength(6)

			for (const id of hex.vertices)
				expect(
					Option.getOrThrow(Array.findFirst(board.vertices, v => v.id === id)).hexes,
				).toContain(hex.id)

			for (const id of hex.edges)
				expect(
					Option.getOrThrow(Array.findFirst(board.edges, e => e.id === id)).adjacentHexes,
				).toContain(hex.id)

			for (const id of hex.neighbors)
				expect(
					Option.getOrThrow(Array.findFirst(board.hexes, h => h.id === id)).neighbors,
				).toContain(hex.id)
		}

		for (const edge of board.edges) {
			expect(edge.vertices[0]).not.toBe(edge.vertices[1])

			for (const id of edge.vertices)
				expect(
					Option.getOrThrow(Array.findFirst(board.vertices, v => v.id === id)).edges,
				).toContain(edge.id)

			for (const id of edge.adjacentHexes) {
				const hex = Option.getOrThrow(Array.findFirst(board.hexes, h => h.id === id))

				expect(hex.edges).toContain(edge.id)

				for (const vertex of edge.vertices) expect(hex.vertices).toContain(vertex)
			}
		}

		for (const vertex of board.vertices) {
			for (const id of vertex.edges)
				expect(
					Option.getOrThrow(Array.findFirst(board.edges, e => e.id === id)).vertices,
				).toContain(vertex.id)

			for (const id of vertex.hexes)
				expect(
					Option.getOrThrow(Array.findFirst(board.hexes, h => h.id === id)).vertices,
				).toContain(vertex.id)
		}
	})
	it("forms a connected graph and one clockwise coast cycle", () => {
		const reached = new Set([Option.getOrThrow(Array.get(board.hexes, 0)).id])

		for (const _ of board.hexes)
			for (const hex of board.hexes) {
				if (reached.has(hex.id)) for (const id of hex.neighbors) reached.add(id)
			}

		expect(reached.size).toBe(19)
		expect(new Set(board.coast).size).toBe(30)

		const cycle = Array.map(board.coast, id =>
			Option.getOrThrow(Array.findFirst(board.edges, e => e.id === id)),
		)

		const points = Array.map(Array.zip(cycle, Array.rotate(cycle, -1)), ([a, b]) => {
			expect(a.adjacentHexes).toHaveLength(1)
			const common = Array.filter(a.vertices, id => b.vertices.includes(id))
			expect(common).toHaveLength(1)

			return Option.getOrThrow(Array.findFirst(board.vertices, v => v.id === common[0])).point
		})

		expect(new Set(Array.map(points, p => `${p.x}:${p.y}`)).size).toBe(30)

		const area = Array.reduce(
			Array.zip(points, Array.rotate(points, -1)),
			0,
			(sum, [a, b]) => sum + a.x * b.y - b.x * a.y,
		)

		expect(area).toBeGreaterThan(0)
	})
})

describe("seeded base setup", () => {
	it("is repeatable, serializable, and versioned", () => {
		expect(createBaseBoard({ seed: 2025 })).toEqual(board)
		expect(
			Schema.decodeSync(Schema.fromJsonString(Board))(
				Schema.encodeSync(Schema.fromJsonString(Board))(board),
			),
		).toEqual(board)
		expect({
			version: board.version,
			rotation: board.rotation,
			faces: Array.map(board.hexes, h => h.face),
			frames: board.frames,
			ports: board.ports,
		}).toMatchSnapshot()
		expect(Array.map(createBaseBoard({ seed: 2026 }).hexes, h => h.face)).not.toEqual(
			Array.map(board.hexes, h => h.face),
		)
	})
	it("replays independently of ambient randomness, prior boards, and disc rotation", () => {
		const input = { seed: 2025, rotation: 3 } satisfies Parameters<typeof createBaseBoard>[0]
		const expected = createBaseBoard(input)

		const replay = Effect.gen(function* () {
			yield* Random.shuffle([1, 2, 3, 4, 5])
			createBaseBoard({ seed: 9000 })
			yield* Random.next

			return createBaseBoard(input)
		})

		for (const ambientSeed of [0, 1, "unrelated"])
			expect(Effect.runSync(replay.pipe(Random.withSeed(ambientSeed)))).toEqual(expected)

		for (const rotation of rotations) {
			const rotated = createBaseBoard({ seed: input.seed, rotation })

			expect(Array.map(rotated.hexes, hex => hex.face.terrain)).toEqual(
				Array.map(expected.hexes, hex => hex.face.terrain),
			)
			expect(rotated.frames).toEqual(expected.frames)
			expect(rotated.ports).toEqual(expected.ports)
		}
	})
	it("validates seed and rotation at the constructor boundary", () => {
		for (const seed of [-1, 0x100000000, 1.5, NaN, Infinity])
			expect(() => createBaseBoard({ seed })).toThrow()
		expect(() => createBaseBoard({ seed: 0 })).not.toThrow()
		expect(() => createBaseBoard({ seed: 0xffffffff })).not.toThrow()
	})
	it("preserves terrain and disc counts across seeds", () => {
		for (let seed = 0; seed < 100; seed++) {
			const result = createBaseBoard({ seed })

			const counts = (terrain: string) =>
				Array.filter(result.hexes, h => h.face.terrain === terrain).length

			expect([
				counts("forest"),
				counts("pasture"),
				counts("fields"),
				counts("hills"),
				counts("mountains"),
				counts("desert"),
			]).toEqual([4, 4, 4, 3, 3, 1])

			const desert = Option.getOrThrow(
				Array.findFirst(result.hexes, h => h.face.terrain === "desert"),
			)

			expect(desert.id).toBe(result.robber)
			expect(desert.face).not.toHaveProperty("number")
		}
	})
	it("places A through R counterclockwise, skipping every desert position in all six rotations", () => {
		const desertPositions = new Set<string>()
		const seenRotations = new Set<number>()

		for (let seed = 0; seed < 200; seed++) {
			seenRotations.add(createBaseBoard({ seed }).rotation)

			for (const rotation of rotations) {
				const result = createBaseBoard({ seed, rotation })
				desertPositions.add(result.robber)

				const ordered = Array.map(expectedPath, pair => {
					let q = Option.getOrThrow(Array.get(pair, 0))
					let r = Option.getOrThrow(Array.get(pair, 1))

					for (let turn = 0; turn < rotation; turn++) [q, r] = [-r, q + r]

					return Option.getOrThrow(
						Array.findFirst(result.hexes, h => h.axial.q === q && h.axial.r === r),
					)
				})

				expect(new Set(Array.map(ordered, h => h.id)).size).toBe(19)
				expect(
					Array.flatMap(ordered, h => (h.face.terrain === "desert" ? [] : [h.face.number])),
				).toEqual(numbers)
			}
		}

		expect(desertPositions.size).toBe(19)
		expect(seenRotations.size).toBe(6)
	})
})

describe("physical sea frames", () => {
	const expected = [
		[
			[0, "generic"],
			[3, "wool"],
		],
		[[2, "generic"]],
		[
			[0, "generic"],
			[3, "brick"],
		],
		[[2, "lumber"]],
		[
			[0, "generic"],
			[3, "grain"],
		],
		[[2, "ore"]],
	]

	it("anchors the clockwise coast at the documented upper-left seam", () => {
		const first = Option.getOrThrow(
			Array.findFirst(board.edges, edge => edge.id === board.coast[0]),
		)

		expect(first.vertices).toEqual(["v:-3:-7", "v:-2:-8"])
	})
	it("preserves printed frames and port access under whole-piece shuffling", () => {
		const permutations = new Set<string>()

		for (let seed = 0; seed < 100; seed++) {
			const result = createBaseBoard({ seed })
			expect(result.frames).toHaveLength(6)
			expect(new Set(Array.map(result.frames, frame => frame.id)).size).toBe(6)
			expect(result.ports).toHaveLength(9)
			expect(new Set(Array.map(result.ports, port => port.id)).size).toBe(9)
			expect(Array.filter(result.ports, port => port.trade.kind === "generic")).toHaveLength(4)
			expect(
				Array.flatMap(result.ports, port =>
					port.trade.kind === "resource" ? [port.trade.resource] : [],
				).sort(),
			).toEqual(["brick", "grain", "lumber", "ore", "wool"])

			const vertices = Array.flatMap(
				result.ports,
				port =>
					Option.getOrThrow(Array.findFirst(result.edges, edge => edge.id === port.edge)).vertices,
			)

			expect(new Set(vertices).size).toBe(18)
			permutations.add(
				Array.join(
					Array.map(result.frames, frame => `${frame.id}`),
					",",
				),
			)

			for (const [slot, frame] of result.frames.entries()) {
				expect(frame.coast).toEqual(result.coast.slice(slot * 5, slot * 5 + 5))

				const ports = Array.map(frame.ports, id =>
					Option.getOrThrow(Array.findFirst(result.ports, port => port.id === id)),
				)

				expect(
					Array.map(ports, port => [
						frame.coast.indexOf(port.edge),
						port.trade.kind === "generic" ? "generic" : port.trade.resource,
					]),
				).toEqual(expected[frame.id - 1])

				for (const port of ports) {
					expect(port.frame).toBe(frame.id)
					expect(result.coast).toContain(port.edge)
					expect(
						Option.getOrThrow(Array.findFirst(result.edges, edge => edge.id === port.edge))
							.adjacentHexes,
					).toHaveLength(1)
					expect(port.trade.ratio).toBe(port.trade.kind === "generic" ? 3 : 2)
				}
			}
		}

		expect(permutations.size).toBeGreaterThan(1)
	})
})
