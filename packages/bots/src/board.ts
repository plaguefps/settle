import type { SeatId } from "@settle/game-engine"
import type { Board, EdgeId, Hex, HexFace, HexId, Resource, VertexId } from "@settle/game-model"
import { Array, HashMap, HashSet, Option, pipe } from "effect"
import { dual } from "effect/Function"
import { Weights } from "./weights"

/**
 * Scoring helpers over public board data. They estimate value; they never
 * decide legality. Every attempt the bot submits is one the engine projected.
 */

export type Occupancy = {
	readonly buildings: ReadonlyArray<{
		readonly vertex: VertexId
		readonly seat: SeatId
		readonly kind: "settlement" | "city"
	}>
	readonly roads: ReadonlyArray<{ readonly edge: EdgeId; readonly seat: SeatId }>
}

const terrainResource = {
	forest: "lumber",
	pasture: "wool",
	fields: "grain",
	hills: "brick",
	mountains: "ore",
} as const satisfies Record<Exclude<HexFace["terrain"], "desert">, Resource>

/** Dice outcomes out of 36 that produce on this face. */
export const pips = (face: HexFace): number =>
	face.terrain === "desert" ? 0 : 6 - Math.abs(7 - face.number)

/** The resource a face produces, if any. */
const resourceOf = (face: HexFace): Option.Option<Resource> =>
	face.terrain === "desert" ? Option.none() : Option.some(terrainResource[face.terrain])

/** The highest-scoring item; ties keep the earliest, so choices are deterministic. */
export const best: {
	<A>(score: (item: A) => number): (items: ReadonlyArray<A>) => Option.Option<A>
	<A>(items: ReadonlyArray<A>, score: (item: A) => number): Option.Option<A>
} = dual(2, <A>(items: ReadonlyArray<A>, score: (item: A) => number): Option.Option<A> =>
	Option.map(
		Array.reduce(
			items,
			Option.none<{ readonly item: A; readonly value: number }>(),
			(top, item) => {
				const value = score(item)

				return Option.isSome(top) && top.value.value >= value ? top : Option.some({ item, value })
			},
		),
		top => top.item,
	),
)

/** One seat's view of the board for one decision, with its lookups computed once. */
export type Scoring = {
	readonly board: Board
	readonly seat: SeatId
	readonly occupancy: Occupancy
	readonly hex: (id: HexId) => Option.Option<Hex>
	/** Hexes touching a vertex. */
	readonly hexesAt: (vertex: VertexId) => ReadonlyArray<Hex>
	/**
	 * True when nothing stands on the vertex or next to it: the public half of
	 * the distance rule, used only to estimate where the seat might settle.
	 */
	readonly isOpen: (vertex: VertexId) => boolean
	/**
	 * Value of a settlement on the vertex: production pips, distinct
	 * resources, resources the seat does not yet produce, and any port.
	 */
	readonly vertexValue: (vertex: VertexId) => number
	/**
	 * Value of a road on the edge: the best open spot within
	 * `Weights.roadReach` vertices of either endpoint that the seat's roads do
	 * not already reach, discounted by `Weights.roadDecay` per vertex to travel.
	 */
	readonly roadValue: (edge: EdgeId) => number
	/** Open vertices the seat's roads already reach: likely settlement spots. */
	readonly reachableSpots: ReadonlyArray<VertexId>
	/** Unoccupied edges touching the seat's roads or buildings: where its next road could go. */
	readonly frontierEdges: ReadonlyArray<EdgeId>
}

export const scoring = ({
	board,
	occupancy,
	seat,
}: {
	readonly board: Board
	readonly occupancy: Occupancy
	readonly seat: SeatId
}): Scoring => {
	const hexes = HashMap.fromIterable(Array.map(board.hexes, hex => [hex.id, hex] as const))
	const edges = HashMap.fromIterable(Array.map(board.edges, edge => [edge.id, edge] as const))

	const vertexHexes = HashMap.fromIterable(
		Array.map(
			board.vertices,
			vertex =>
				[vertex.id, Array.getSomes(Array.map(vertex.hexes, id => HashMap.get(hexes, id)))] as const,
		),
	)

	const endpoints = (edge: EdgeId): ReadonlyArray<VertexId> =>
		Option.match(HashMap.get(edges, edge), { onNone: () => [], onSome: found => found.vertices })

	const vertexNeighbors = HashMap.fromIterable(
		Array.map(
			board.vertices,
			vertex =>
				[
					vertex.id,
					pipe(
						vertex.edges,
						Array.flatMap(endpoints),
						Array.filter(other => other !== vertex.id),
					),
				] as const,
		),
	)

	const neighbors = (vertex: VertexId) =>
		Option.getOrElse(HashMap.get(vertexNeighbors, vertex), () => [])

	const hexesAt = (vertex: VertexId) => Option.getOrElse(HashMap.get(vertexHexes, vertex), () => [])

	const ports = HashMap.fromIterable(
		Array.flatMap(board.ports, port =>
			Array.map(
				endpoints(port.edge),
				vertex =>
					[
						vertex,
						port.trade.kind === "generic" ? Weights.genericPort : Weights.specificPort,
					] as const,
			),
		),
	)

	/** Pips per resource produced at a vertex. */
	const productionAt = (vertex: VertexId) =>
		Array.reduce(hexesAt(vertex), HashMap.empty<Resource, number>(), (produced, hex) =>
			Option.match(resourceOf(hex.face), {
				onNone: () => produced,
				onSome: resource =>
					HashMap.set(
						produced,
						resource,
						Option.getOrElse(HashMap.get(produced, resource), () => 0) + pips(hex.face),
					),
			}),
		)

	const own = Array.filter(occupancy.buildings, building => building.seat === seat)

	const produced = HashSet.fromIterable(
		Array.flatMap(own, building => Array.fromIterable(HashMap.keys(productionAt(building.vertex)))),
	)

	const occupied = HashSet.fromIterable(Array.map(occupancy.buildings, building => building.vertex))

	const isOpen = (vertex: VertexId) =>
		!HashSet.has(occupied, vertex) &&
		!Array.some(neighbors(vertex), neighbor => HashSet.has(occupied, neighbor))

	const vertexValue = (vertex: VertexId) => {
		const production = productionAt(vertex)

		const pipTotal = Array.reduce(
			Array.fromIterable(HashMap.values(production)),
			0,
			(sum, count) => sum + count,
		)

		const fresh = Array.reduce(Array.fromIterable(production), 0, (sum, [resource, count]) =>
			HashSet.has(produced, resource) ? sum : sum + count,
		)

		return (
			Weights.pip * pipTotal +
			Weights.diversity * HashMap.size(production) +
			Weights.newResource * fresh +
			Option.getOrElse(HashMap.get(ports, vertex), () => 0)
		)
	}

	const reached = HashSet.fromIterable(
		pipe(
			occupancy.roads,
			Array.filter(road => road.seat === seat),
			Array.flatMap(road => endpoints(road.edge)),
		),
	)

	const roadValue = (edge: EdgeId) => {
		let top = 0
		let frontier = endpoints(edge)
		let seen = HashSet.fromIterable(frontier)

		for (let distance = 0; distance <= Weights.roadReach; distance++) {
			for (const vertex of frontier) {
				// A spot the seat already reaches gains nothing from this road.
				if (!isOpen(vertex) || HashSet.has(reached, vertex)) continue
				top = Math.max(top, vertexValue(vertex) * Weights.roadDecay ** distance)
			}

			const next = pipe(
				frontier,
				Array.flatMap(neighbors),
				Array.filter(vertex => !HashSet.has(seen, vertex)),
				Array.dedupe,
			)

			seen = HashSet.union(seen, HashSet.fromIterable(next))
			frontier = next
		}

		return top
	}

	const taken = HashSet.fromIterable(Array.map(occupancy.roads, road => road.edge))

	const network = HashSet.union(
		reached,
		HashSet.fromIterable(Array.map(own, building => building.vertex)),
	)

	return {
		board,
		seat,
		occupancy,
		hex: id => HashMap.get(hexes, id),
		hexesAt,
		isOpen,
		vertexValue,
		roadValue,
		reachableSpots: Array.filter(Array.fromIterable(reached), isOpen),
		frontierEdges: pipe(
			board.edges,
			Array.filter(
				edge =>
					!HashSet.has(taken, edge.id) &&
					Array.some(edge.vertices, vertex => HashSet.has(network, vertex)),
			),
			Array.map(edge => edge.id),
		),
	}
}
