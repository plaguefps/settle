import type { Axial, HexTopology, LatticePoint, Vertex } from "./schema"
import { Array, Effect, Number, Option, Order, Schema } from "effect"
import { Edge, EdgeId, HexId, VertexId } from "./schema"

export const hexId = ({ q, r }: Axial): HexId => HexId.make(`h:${q}:${r}`)

const vertexId = ({ x, y }: LatticePoint): VertexId => VertexId.make(`v:${x}:${y}`)

const comparePoints = Order.combine(
	Order.mapInput(Number.Order, (p: LatticePoint) => p.x),
	Order.mapInput(Number.Order, (p: LatticePoint) => p.y),
)

const corners = (axial: Axial): readonly LatticePoint[] => {
	const x = 2 * axial.q + axial.r
	const y = 3 * axial.r

	return [
		{ x, y: y - 2 },
		{ x: x + 1, y: y - 1 },
		{ x: x + 1, y: y + 1 },
		{ x, y: y + 2 },
		{ x: x - 1, y: y + 1 },
		{ x: x - 1, y: y - 1 },
	]
}

const sides = (axial: Axial) => {
	const points = corners(axial)

	return Array.map(Array.zip(points, Array.rotate(points, -1)), ([a, b]) => {
		const [first, second] = comparePoints(a, b) < 0 ? [a, b] : [b, a]

		return {
			id: EdgeId.make(`e:${vertexId(first)}|${vertexId(second)}`),
			vertices: [vertexId(first), vertexId(second)] satisfies Edge["vertices"],
		}
	})
}

export const baseTopology = Effect.gen(function* () {
	const cells: Axial[] = []

	for (let r = -2; r <= 2; r++) {
		for (let q = -2; q <= 2; q++) {
			if (Math.abs(q + r) <= 2) cells.push({ q, r })
		}
	}

	const allSides = Array.flatMap(cells, sides)
	const uniqueSides = Array.dedupeWith(allSides, (a, b) => a.id === b.id)

	// The fixed radius-two lattice gives each generated edge one or two adjacent hexes.
	const edges: readonly Edge[] = yield* Effect.forEach(
		uniqueSides,
		edge =>
			Schema.decodeUnknownEffect(Edge)({
				...edge,
				adjacentHexes: Array.map(
					Array.filter(cells, cell => Array.some(sides(cell), side => side.id === edge.id)),
					hexId,
				),
			}),
		{ concurrency: 1 },
	).pipe(Effect.orDie)

	const allPoints = Array.flatMap(cells, corners)
	const uniquePoints = Array.dedupeWith(allPoints, (a, b) => vertexId(a) === vertexId(b))

	const vertices: readonly Vertex[] = Array.map(Array.sort(uniquePoints, comparePoints), point => ({
		id: vertexId(point),
		point,
		edges: Array.map(
			Array.filter(edges, edge => edge.vertices.includes(vertexId(point))),
			edge => edge.id,
		),
		hexes: Array.map(
			Array.filter(cells, cell =>
				Array.some(corners(cell), corner => vertexId(corner) === vertexId(point)),
			),
			hexId,
		),
	}))

	const hexes: readonly HexTopology[] = Array.map(cells, axial => ({
		id: hexId(axial),
		axial,
		vertices: Array.map(corners(axial), vertexId),
		edges: Array.map(sides(axial), edge => edge.id),
		neighbors: Array.map(
			Array.filter(
				cells,
				other =>
					other !== axial &&
					Array.some(sides(other), side => Array.some(sides(axial), edge => edge.id === side.id)),
			),
			hexId,
		),
	}))

	const coastal = Array.filter(edges, edge => edge.adjacentHexes.length === 1)
	const coast: EdgeId[] = []
	let current = vertexId({ x: -3, y: -7 })

	for (const _ of coastal) {
		const next = Array.findFirst(
			coastal,
			edge =>
				!coast.includes(edge.id) &&
				edge.vertices.includes(current) &&
				(coast.length !== 0 || edge.vertices.includes(vertexId({ x: -2, y: -8 }))),
		)

		if (Option.isNone(next)) {
			return yield* Effect.die("Base coast is disconnected")
		}

		coast.push(next.value.id)
		const [a, b] = next.value.vertices
		current = a === current ? b : a
	}

	return { hexes, vertices, edges, coast }
})
