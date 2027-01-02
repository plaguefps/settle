import type { Board, EdgeId, LatticePoint, VertexId } from "@settle/game-model"
import { Array, Option } from "effect"

/** A point in board units. The middle of the island is at zero. */
export type Point = { readonly x: number; readonly y: number }

/** The board's drawing area in board units. It holds the sea's frame and its shadow. */
export const boardView = { x: -346, y: -298, width: 692, height: 616 } as const

export const projectLattice = (point: LatticePoint): Point => ({
	x: (Math.sqrt(3) / 2) * 58 * point.x,
	y: 29 * point.y,
})

export const hexCenter = (hex: Board["hexes"][number]) =>
	projectLattice({ x: 2 * hex.axial.q + hex.axial.r, y: 3 * hex.axial.r })

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a lookup, called with the board and a place on it.
export const vertexPoint = (board: Board, id: VertexId): Point =>
	// Views name only vertices of their own board; absence means mismatched projections.
	projectLattice(Option.getOrThrow(Array.findFirst(board.vertices, item => item.id === id)).point)

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a lookup, called with the board and a place on it.
export const edgeOf = (board: Board, id: EdgeId) =>
	// Views, coasts and ports name only edges of their own board; absence means corrupt topology.
	Option.getOrThrow(Array.findFirst(board.edges, item => item.id === id))

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a lookup, called with the board and a place on it.
export const edgeEnds = (board: Board, id: EdgeId): readonly [Point, Point] => {
	const [a, b] = edgeOf(board, id).vertices

	return [vertexPoint(board, a), vertexPoint(board, b)]
}

export const middle = ([a, b]: readonly [Point, Point]): Point => ({
	x: (a.x + b.x) / 2,
	y: (a.y + b.y) / 2,
})

/** The coast's corners in order, once round the island. */
export const coastOf = (board: Board): ReadonlyArray<Point> => {
	const edges = Array.map(board.coast, id => edgeOf(board, id).vertices)

	return Array.map(edges, ([a, b], index) => {
		const next = Array.getUnsafe(edges, (index + 1) % edges.length)

		return vertexPoint(board, next.includes(a) ? a : b)
	})
}

/** A coordinate as an SVG attribute writes it. */
export const show = (value: number) => value.toFixed(1)
