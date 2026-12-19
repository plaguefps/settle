import type { SeatId } from "@settle/game-engine"
import type { Board, EdgeId, HexFace, HexId, Resource, VertexId } from "@settle/game-model"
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
export const resourceOf = (face: HexFace): Option.Option<Resource> =>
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
export const scoring = ({
	board,
	occupancy,
	seat,
}: {
	readonly board: Board
	readonly occupancy: Occupancy
	readonly seat: SeatId
}) => {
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
		edges.pipe(
			HashMap.get(edge),
			Option.match({ onNone: () => [], onSome: found => found.vertices }),
		)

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
		vertexNeighbors.pipe(
			HashMap.get(vertex),
			Option.getOrElse(() => []),
		)

	const hexesAt = (vertex: VertexId) =>
		vertexHexes.pipe(
			HashMap.get(vertex),
			Option.getOrElse(() => []),
		)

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

	/** Resources produced at a vertex, once per producing hex. */
	const resourcesAt = (vertex: VertexId) =>
		Array.getSomes(Array.map(hexesAt(vertex), hex => resourceOf(hex.face)))

	const own = Array.filter(occupancy.buildings, building => building.seat === seat)

	const produced = HashSet.fromIterable(
		Array.flatMap(own, building => resourcesAt(building.vertex)),
	)

	const occupied = HashSet.fromIterable(Array.map(occupancy.buildings, building => building.vertex))

	/**
	 * True when nothing stands on the vertex or next to it: the public half of
	 * the distance rule, used only to estimate where the seat might settle.
	 */
	const isOpen = (vertex: VertexId) =>
		!HashSet.has(occupied, vertex) &&
		!Array.some(neighbors(vertex), neighbor => HashSet.has(occupied, neighbor))

	/**
	 * Value of a settlement on the vertex: production pips, distinct
	 * resources, resources the seat does not yet produce, and any port.
	 */
	const vertexValue = (vertex: VertexId) => {
		const pipsWhere = (keep: (face: HexFace) => boolean) =>
			Array.reduce(hexesAt(vertex), 0, (sum, hex) => (keep(hex.face) ? sum + pips(hex.face) : sum))

		return (
			Weights.pip * pipsWhere(() => true) +
			Weights.diversity * HashSet.size(HashSet.fromIterable(resourcesAt(vertex))) +
			Weights.newResource *
				pipsWhere(face => Option.exists(resourceOf(face), r => !HashSet.has(produced, r))) +
			ports.pipe(
				HashMap.get(vertex),
				Option.getOrElse(() => 0),
			)
		)
	}

	/** A road cannot continue through another seat's building. */
	const passable = (vertex: VertexId) =>
		!Array.some(
			occupancy.buildings,
			building => building.vertex === vertex && building.seat !== seat,
		)

	const reached = HashSet.fromIterable(
		pipe(
			occupancy.roads,
			Array.filter(road => road.seat === seat),
			Array.flatMap(road => endpoints(road.edge)),
			Array.filter(passable),
		),
	)

	const network = HashSet.union(
		reached,
		HashSet.fromIterable(Array.map(own, building => building.vertex)),
	)

	/**
	 * Value of a road on the edge: the best open spot within
	 * `Weights.roadReach` vertices of its new endpoint that the seat's roads do
	 * not already reach, discounted by `Weights.roadDecay` per vertex to travel.
	 * The search never walks back through the seat's network or through
	 * another seat's building.
	 */
	const roadValue = (edge: EdgeId) => {
		let top = 0
		let seen = HashSet.union(network, HashSet.fromIterable(endpoints(edge)))

		let frontier = Array.filter(
			endpoints(edge),
			vertex => !HashSet.has(network, vertex) && passable(vertex),
		)

		for (let distance = 0; distance <= Weights.roadReach; distance++) {
			for (const vertex of frontier) {
				if (!isOpen(vertex)) continue
				top = Math.max(top, vertexValue(vertex) * Weights.roadDecay ** distance)
			}

			const next = pipe(
				frontier,
				Array.flatMap(neighbors),
				Array.filter(vertex => !HashSet.has(seen, vertex) && passable(vertex)),
				Array.dedupe,
			)

			seen = HashSet.union(seen, HashSet.fromIterable(next))
			frontier = next
		}

		return top
	}

	const taken = HashSet.fromIterable(Array.map(occupancy.roads, road => road.edge))

	return {
		seat,
		occupancy,
		hex: (id: HexId) => HashMap.get(hexes, id),
		hexesAt,
		vertexValue,
		roadValue,
		/** Open vertices the seat's roads already reach: likely settlement spots. */
		reachableSpots: reached.pipe(Array.fromIterable, Array.filter(isOpen)),
		/** Unoccupied edges touching the seat's roads or buildings: where its next road could go. */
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
