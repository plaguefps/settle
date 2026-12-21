import { bestRates, roadLength, type PlayerView, type SeatId } from "@settle/game-engine"
import {
	type Board,
	type EdgeId,
	type HexFace,
	type HexId,
	Resource,
	type VertexId,
} from "@settle/game-model"
import { Array, HashMap, HashSet, Option, pipe } from "effect"
import { dual } from "effect/Function"
import { type Income } from "./income"
import { Weights } from "./weights"

/**
 * Facts and estimates from public board data. They estimate value; they never
 * decide legality. Every attempt the bot submits is one the engine projected.
 */

export type Occupancy = Pick<PlayerView, "buildings" | "roads">

type Building = Occupancy["buildings"][number]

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

type Best = {
	<A>(score: (item: A) => number): (items: ReadonlyArray<A>) => Option.Option<A>
	<A>(items: ReadonlyArray<A>, score: (item: A) => number): Option.Option<A>
}

type ScoredItem<A> = { readonly item: A; readonly value: number }

/** The highest-scoring item; ties keep the earliest. */
export const best: Best = dual(
	2,
	<A>(items: ReadonlyArray<A>, score: (item: A) => number): Option.Option<A> =>
		Option.map(
			Array.reduce(items, Option.none<ScoredItem<A>>(), (top, item) => {
				const value = score(item)

				return Option.isSome(top) && top.value.value >= value ? top : Option.some({ item, value })
			}),
			top => top.item,
		),
)

type Near<A> = {
	readonly score: (item: A) => number
	/** The share of the best score that another may fall short by. */
	readonly within: number
}

type NearBest = {
	<A>(near: Near<A>): (items: ReadonlyArray<A>) => ReadonlyArray<A>
	<A>(items: ReadonlyArray<A>, near: Near<A>): ReadonlyArray<A>
}

/**
 * Every item that scores about as well as the best one, so a pick among them is
 * never clearly worse.
 */
export const nearBest: NearBest = dual(
	2,
	<A>(items: ReadonlyArray<A>, { score, within }: Near<A>): ReadonlyArray<A> => {
		const scored = Array.map(items, item => ({ item, value: score(item) }))
		const top = Array.reduce(scored, -Infinity, (most, { value }) => Math.max(most, value))

		return Array.map(
			Array.filter(scored, ({ value }) => value >= top - within * Math.abs(top)),
			({ item }) => item,
		)
	},
)

/** An open vertex the seat could settle, and the roads it still needs to get there, in order. */
export type Spot = { readonly vertex: VertexId; readonly path: ReadonlyArray<EdgeId> }

type ReadingInput = {
	readonly board: Board
	readonly occupancy: Occupancy
	readonly seat: SeatId
	/** Seats at the table, so dice rolled in a round. */
	readonly seats: number
}

/** One seat's reading of the board for one decision, with its lookups computed once. */
export const reading = ({ board, occupancy, seat, seats }: ReadingInput) => {
	const hexes = HashMap.fromIterable(Array.map(board.hexes, hex => [hex.id, hex] as const))
	const edges = HashMap.fromIterable(Array.map(board.edges, edge => [edge.id, edge] as const))

	const vertices = HashMap.fromIterable(
		Array.map(board.vertices, vertex => [vertex.id, vertex] as const),
	)

	const endpoints = (edge: EdgeId): ReadonlyArray<VertexId> =>
		edges.pipe(
			HashMap.get(edge),
			Option.match({ onNone: () => [], onSome: found => found.vertices }),
		)

	const hexesAt = (vertex: VertexId) =>
		vertices.pipe(
			HashMap.get(vertex),
			Option.match({
				onNone: () => [],
				onSome: found => Array.getSomes(Array.map(found.hexes, id => HashMap.get(hexes, id))),
			}),
		)

	const taken = HashSet.fromIterable(Array.map(occupancy.roads, road => road.edge))

	/** Each edge at a vertex with the vertex at its other end. */
	const stepsFrom = (vertex: VertexId) =>
		vertices.pipe(
			HashMap.get(vertex),
			Option.match({
				onNone: () => [],
				onSome: found =>
					Array.flatMap(found.edges, edge =>
						Array.map(
							Array.filter(endpoints(edge), other => other !== vertex),
							to => ({ edge, to }),
						),
					),
			}),
		)

	const ownBuildings = Array.filter(occupancy.buildings, building => building.seat === seat)

	const occupied = HashMap.fromIterable(
		Array.map(occupancy.buildings, building => [building.vertex, building.seat] as const),
	)

	/**
	 * True when nothing stands on the vertex or next to it: the public half of
	 * the distance rule, used only to estimate where the seat might settle.
	 */
	const isOpen = (vertex: VertexId) =>
		!HashMap.has(occupied, vertex) &&
		!Array.some(stepsFrom(vertex), ({ to }) => HashMap.has(occupied, to))

	/** A road cannot continue through another seat's building. */
	const passable = (vertex: VertexId) =>
		occupied.pipe(
			HashMap.get(vertex),
			Option.match({ onNone: () => true, onSome: holder => holder === seat }),
		)

	/** Where the seat's next road could start: its buildings, and the ends of its roads. */
	const network = pipe(
		occupancy.roads,
		Array.filter(road => road.seat === seat),
		Array.flatMap(road => endpoints(road.edge)),
		Array.filter(passable),
		Array.appendAll(Array.map(ownBuildings, building => building.vertex)),
		Array.dedupe,
	)

	/** What the pieces on `buildings` earn in a round, and the bank rates their ports give. */
	const incomeOf = (buildings: ReadonlyArray<Building>, owner: SeatId): Income => {
		const cards = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

		for (const building of buildings) {
			if (building.seat !== owner) continue

			for (const hex of hexesAt(building.vertex)) {
				const resource = resourceOf(hex.face)

				if (Option.isSome(resource))
					cards[resource.value] +=
						((building.kind === "city" ? 2 : 1) * pips(hex.face) * seats) / 36
			}
		}

		return { cards, rates: bestRates({ pieces: { board, buildings }, seat: owner }) }
	}

	/**
	 * The open vertices that roads could still reach from `starts`, each by its
	 * shortest way over free edges, with at most `Weights.roadReach` more roads.
	 */
	const spotsFrom = (starts: ReadonlyArray<Spot>): ReadonlyArray<Spot> => {
		let seen = HashSet.fromIterable(Array.map(starts, ({ vertex }) => vertex))
		let frontier = starts
		const spots: Array<Spot> = []

		for (let roads = 0; roads <= Weights.roadReach; roads++) {
			spots.push(...Array.filter(frontier, ({ vertex }) => isOpen(vertex)))
			const next: Array<Spot> = []

			for (const { vertex, path } of frontier)
				for (const { edge, to } of stepsFrom(vertex)) {
					if (HashSet.has(taken, edge) || HashSet.has(seen, to) || !passable(to)) continue
					seen = HashSet.add(seen, to)
					next.push({ vertex: to, path: [...path, edge] })
				}

			frontier = next
		}

		return spots
	}

	/** Free edges at `ends`: where a road could go next. */
	const freeEdges = (ends: ReadonlyArray<VertexId>, used: ReadonlyArray<EdgeId>) =>
		pipe(
			Array.flatMap(ends, stepsFrom),
			Array.map(({ edge }) => edge),
			Array.filter(edge => !HashSet.has(taken, edge) && !used.includes(edge)),
			Array.dedupe,
		)

	const longest = roadLength({ pieces: { board, ...occupancy }, seat })

	/**
	 * The roads, at most `most`, that make the seat's longest road at least
	 * `length`, taking at each step the one that lengthens it the most. None
	 * when a step lengthens nothing or `most` are not enough.
	 */
	const extension = (length: number, most: number): Option.Option<ReadonlyArray<EdgeId>> => {
		const path: Array<EdgeId> = []
		const ends = [...network]

		const lengthWith = (added: ReadonlyArray<EdgeId>) => {
			const roads = [...occupancy.roads, ...Array.map(added, edge => ({ edge, seat }))]

			return roadLength({ pieces: { board, ...occupancy, roads }, seat })
		}

		let reached = longest

		while (reached < length && path.length < most) {
			const next = best(
				Array.map(freeEdges(ends, path), edge => ({ edge, length: lengthWith([...path, edge]) })),
				option => option.length,
			)

			if (Option.isNone(next) || next.value.length <= reached) return Option.none()
			path.push(next.value.edge)
			ends.push(...Array.filter(endpoints(next.value.edge), passable))
			reached = next.value.length
		}

		return reached < length ? Option.none() : Option.some(path)
	}

	return {
		seat,
		occupancy,
		ownBuildings,
		hex: (id: HexId) => HashMap.get(hexes, id),
		incomeOf,
		/** The length of the seat's longest road. */
		longest,
		extension,
		/** Where the seat could settle from the roads it has, nearest first. */
		spots: spotsFrom(Array.map(network, vertex => ({ vertex, path: [] }))),
		/** Where a first road on `edge` would lead, away from the seat's own buildings. */
		spotsBeyond: (edge: EdgeId) =>
			spotsFrom(
				Array.map(
					Array.filter(endpoints(edge), vertex => !HashMap.has(occupied, vertex)),
					vertex => ({ vertex, path: [edge] }),
				),
			),
	}
}

export type Reading = ReturnType<typeof reading>
