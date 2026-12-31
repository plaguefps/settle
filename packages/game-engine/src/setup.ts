import { Board, EdgeId, Resource, VertexId } from "@settle/game-model"
import { Array, Effect, Option, Record, Result, Schema } from "effect"
import { bankInView, BankPiles, deckSize } from "./bank"
import { GameRules, standardRules } from "./rules"

export const SeatCount = Schema.Literals([3, 4])

export type SeatCount = typeof SeatCount.Type

export const SeatId = Schema.Literals(["A", "B", "C", "D"])

export type SeatId = typeof SeatId.Type

export const SetupGeneration = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
)

export type SetupGeneration = typeof SetupGeneration.Type

export const SetupStep = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 16 }))

export type SetupStep = typeof SetupStep.Type

export const SetupToken = Schema.Struct({ generation: SetupGeneration, step: SetupStep })

export type SetupToken = typeof SetupToken.Type

export const SetupPlacement = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("settlement"), vertex: VertexId }),
	Schema.Struct({ kind: Schema.Literal("road"), edge: EdgeId }),
])

export type SetupPlacement = typeof SetupPlacement.Type

export const SetupAttempt = Schema.Struct({
	expected: SetupToken,
	seat: SeatId,
	placement: SetupPlacement,
})

export type SetupAttempt = typeof SetupAttempt.Type

const Snapshot = Schema.Struct({
	board: Board,
	/** What the game after this placement is played by. Setups stored before tables chose have the usual rules. */
	rules: GameRules.pipe(Schema.withDecodingDefaultKey(Effect.succeed(standardRules))),
	seatCount: SeatCount,
	/** The seat that places first, and rolls first after placement. Setups stored before it was drawn have seat A. */
	first: SeatId.pipe(Schema.withDecodingDefaultKey(Effect.succeed("A"))),
	generation: SetupGeneration,
	placements: Schema.Array(SetupPlacement).check(Schema.isBetweenLength(0, 16)),
})

type Snapshot = typeof Snapshot.Type

export const Setup = Snapshot.check(Schema.makeFilter<Snapshot>(isValidPrefix))

export type Setup = typeof Setup.Type

export const SetupRejection = Schema.Struct({
	kind: Schema.Literals([
		"complete",
		"stale",
		"wrong-seat",
		"wrong-phase",
		"unknown-vertex",
		"unknown-edge",
		"occupied-vertex",
		"adjacent-settlement",
		"occupied-edge",
		"unrelated-road",
	]),
})

export type SetupRejection = typeof SetupRejection.Type

export const PlacementResult = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("accepted"), setup: Setup }),
	Schema.Struct({ kind: Schema.Literal("rejected"), reason: SetupRejection }),
])

export type PlacementResult = typeof PlacementResult.Type

export const ResourceHand = Schema.Record(
	Resource,
	Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
)

export type ResourceHand = typeof ResourceHand.Type

export const SetupProgress = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal("settlement"),
		seat: SeatId,
		round: Schema.Literals([1, 2]),
		expected: SetupToken,
		legalVertices: Schema.Array(VertexId),
	}),
	Schema.Struct({
		kind: Schema.Literal("road"),
		seat: SeatId,
		round: Schema.Literals([1, 2]),
		settlement: VertexId,
		expected: SetupToken,
		legalEdges: Schema.Array(EdgeId),
	}),
	Schema.Struct({ kind: Schema.Literal("complete") }),
])

export type SetupProgress = typeof SetupProgress.Type

const SetupSupply = Schema.Struct({
	settlements: Schema.Int.check(Schema.isBetween({ minimum: 3, maximum: 5 })),
	roads: Schema.Int.check(Schema.isBetween({ minimum: 13, maximum: 15 })),
	cities: Schema.Literal(4),
})

export const SetupProjection = Schema.Struct({
	generation: SetupGeneration,
	progress: SetupProgress,
	seats: Schema.Array(
		Schema.Struct({
			id: SeatId,
			supply: SetupSupply,
			hand: ResourceHand,
		}),
	).check(Schema.isBetweenLength(3, 4)),
	settlements: Schema.Array(Schema.Struct({ vertex: VertexId, seat: SeatId })).check(
		Schema.isBetweenLength(0, 8),
	),
	roads: Schema.Array(Schema.Struct({ edge: EdgeId, seat: SeatId })).check(
		Schema.isBetweenLength(0, 8),
	),
})

export type SetupProjection = typeof SetupProjection.Type

const owner = ({ seatCount, first }: Snapshot, step: number): SeatId => {
	const pair = Math.floor(step / 2)
	const turn = pair < seatCount ? pair : 2 * seatCount - 1 - pair

	// The remainder keeps the index within the roster.
	return Option.getOrThrow(
		Array.get(SeatId.literals, (SeatId.literals.indexOf(first) + turn) % seatCount),
	)
}

const progressAt = (setup: Snapshot): SetupProgress => {
	const step = setup.placements.length

	if (step === 4 * setup.seatCount) return { kind: "complete" }
	const seat = owner(setup, step)
	const round = step < 2 * setup.seatCount ? 1 : 2
	const expected = { generation: setup.generation, step }

	if (step % 2 === 0) return { kind: "settlement", seat, round, expected, legalVertices: [] }
	// An odd placement count has a preceding placement.
	const previous = Option.getOrThrow(Array.last(setup.placements))

	// Prefix validation alternates settlements and roads; a road here is an engine defect.
	if (previous.kind !== "settlement") throw new Error("Invalid setup prefix")

	return { kind: "road", seat, round, expected, settlement: previous.vertex, legalEdges: [] }
}

const rejectTarget = (
	setup: Snapshot,
	progress: SetupProgress,
	placement: SetupPlacement,
): Option.Option<SetupRejection> => {
	if (progress.kind === "complete") return Option.some({ kind: "complete" })

	if (progress.kind !== placement.kind) return Option.some({ kind: "wrong-phase" })

	if (placement.kind === "settlement") {
		if (!Array.some(setup.board.vertices, vertex => vertex.id === placement.vertex))
			return Option.some({ kind: "unknown-vertex" })

		const occupied = (vertex: VertexId) =>
			Array.some(setup.placements, entry => entry.kind === "settlement" && entry.vertex === vertex)

		if (occupied(placement.vertex)) return Option.some({ kind: "occupied-vertex" })

		if (
			Array.some(
				setup.board.edges,
				edge => edge.vertices.includes(placement.vertex) && Array.some(edge.vertices, occupied),
			)
		)
			return Option.some({ kind: "adjacent-settlement" })

		return Option.none()
	}

	const edge = Array.findFirst(setup.board.edges, edge => edge.id === placement.edge)

	if (Option.isNone(edge)) return Option.some({ kind: "unknown-edge" })

	if (Array.some(setup.placements, entry => entry.kind === "road" && entry.edge === placement.edge))
		return Option.some({ kind: "occupied-edge" })

	if (progress.kind === "road" && !edge.value.vertices.includes(progress.settlement))
		return Option.some({ kind: "unrelated-road" })

	return Option.none()
}

function isValidPrefix(snapshot: Snapshot): boolean {
	if (SeatId.literals.indexOf(snapshot.first) >= snapshot.seatCount) return false

	if (snapshot.placements.length > 4 * snapshot.seatCount) return false

	for (const [step, placement] of snapshot.placements.entries()) {
		const prefix = { ...snapshot, placements: snapshot.placements.slice(0, step) }

		if (Option.isSome(rejectTarget(prefix, progressAt(prefix), placement))) return false
	}

	return true
}

type CreateSetupInput = {
	readonly board: Board
	readonly seatCount: SeatCount
	readonly generation: SetupGeneration
}

/** An empty setup for the usual game, which seat A starts. */
export const createSetup = (args: CreateSetupInput): Setup =>
	Setup.make({ ...args, rules: standardRules, first: "A", placements: [] })

/** The same setup, for a game by the rules a table chose. */
export const withRules =
	(rules: GameRules) =>
	(setup: Setup): Setup =>
		Setup.make({ ...setup, rules })

/** The same setup, started by another of its seats. Only for a setup with nothing placed yet. */
export const withFirst =
	(first: SeatId) =>
	(setup: Setup): Setup =>
		Setup.make({ ...setup, first })

type AttemptPlacementInput = {
	readonly setup: Setup
	readonly attempt: SetupAttempt
}

export const attemptPlacement = ({ setup, attempt }: AttemptPlacementInput): PlacementResult => {
	const progress = progressAt(setup)

	if (progress.kind === "complete") return { kind: "rejected", reason: { kind: "complete" } }

	if (
		attempt.expected.generation !== setup.generation ||
		attempt.expected.step !== setup.placements.length
	)
		return { kind: "rejected", reason: { kind: "stale" } }

	if (attempt.seat !== progress.seat) return { kind: "rejected", reason: { kind: "wrong-seat" } }
	const rejection = rejectTarget(setup, progress, attempt.placement)

	if (Option.isSome(rejection)) return { kind: "rejected", reason: rejection.value }

	return {
		kind: "accepted",
		setup: { ...setup, placements: [...setup.placements, attempt.placement] },
	}
}

const terrainResource = {
	forest: "lumber",
	pasture: "wool",
	fields: "grain",
	hills: "brick",
	mountains: "ore",
} satisfies Record<"forest" | "pasture" | "fields" | "hills" | "mountains", Resource>

export const projectSetup = (setup: Setup): SetupProjection => {
	const progress = progressAt(setup)
	const settlements: Array<SetupProjection["settlements"][number]> = []
	const roads: Array<SetupProjection["roads"][number]> = []

	const projectedSeats = Array.map(SeatId.literals.slice(0, setup.seatCount), id => {
		const hand = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }
		let settlementCount = 0
		let roadCount = 0

		for (const [step, placement] of setup.placements.entries()) {
			if (owner(setup, step) !== id) continue

			if (placement.kind === "road") {
				roads.push({ edge: placement.edge, seat: id })
				roadCount++
			} else {
				settlements.push({ vertex: placement.vertex, seat: id })
				settlementCount++

				if (step < 2 * setup.seatCount) continue

				for (const hex of setup.board.hexes) {
					if (hex.vertices.includes(placement.vertex) && hex.face.terrain !== "desert")
						hand[terrainResource[hex.face.terrain]]++
				}
			}
		}

		return {
			id,
			supply: { settlements: 5 - settlementCount, roads: 15 - roadCount, cities: 4 },
			hand,
		} satisfies SetupProjection["seats"][number]
	})

	let legalProgress = progress

	if (progress.kind === "settlement") {
		legalProgress = {
			...progress,
			legalVertices: Array.filterMap(setup.board.vertices, vertex =>
				Option.isNone(rejectTarget(setup, progress, { kind: "settlement", vertex: vertex.id }))
					? Result.succeed(vertex.id)
					: Result.failVoid,
			),
		}
	} else if (progress.kind === "road") {
		legalProgress = {
			...progress,
			legalEdges: Array.filterMap(setup.board.edges, edge =>
				Option.isNone(rejectTarget(setup, progress, { kind: "road", edge: edge.id }))
					? Result.succeed(edge.id)
					: Result.failVoid,
			),
		}
	}

	return {
		generation: setup.generation,
		progress: legalProgress,
		seats: projectedSeats,
		settlements,
		roads,
	}
}

export const PlacementProgress = Schema.Union([
	...SetupProgress.members,
	Schema.Struct({
		kind: Schema.Literal("waiting"),
		seat: SeatId,
		round: Schema.Literals([1, 2]),
		placement: Schema.Literals(["settlement", "road"]),
	}),
])

export type PlacementProgress = typeof PlacementProgress.Type

export const SetupView = Schema.Struct({
	generation: SetupGeneration,
	progress: PlacementProgress,
	own: Schema.Struct({ id: SeatId, hand: ResourceHand }),
	/** The cards left in the bank, or none where the rules hide them. */
	bank: Schema.Option(ResourceHand),
	/** The development cards nobody has bought, or none where the rules hide them. */
	deck: Schema.Option(Schema.Int),
	piles: BankPiles,
	seats: Schema.Array(
		Schema.Struct({
			id: SeatId,
			supply: SetupSupply,
			handCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
		}),
	).check(Schema.isBetweenLength(3, 4)),
	settlements: SetupProjection.fields.settlements,
	roads: SetupProjection.fields.roads,
})

export type SetupView = typeof SetupView.Type

type ProjectPlacementInput = {
	readonly setup: Setup
	readonly viewer: SeatId
}

/**
 * Projects setup for one seated viewer. Only `own` holds a resource hand, and
 * only the seat that must place receives the captured token and legal targets.
 * Callers authorize the viewer against the roster before projecting.
 */
export const projectPlacement = ({ setup, viewer }: ProjectPlacementInput): SetupView => {
	const view = projectSetup(setup)
	const own = Array.findFirst(view.seats, seat => seat.id === viewer)

	// Callers authorize the viewer against the seated roster before projecting.
	if (Option.isNone(own)) throw new Error(`Seat ${viewer} is not seated`)

	const { progress } = view

	return {
		generation: view.generation,
		progress:
			progress.kind === "complete" || progress.seat === viewer
				? progress
				: { kind: "waiting", seat: progress.seat, round: progress.round, placement: progress.kind },
		own: { id: viewer, hand: own.value.hand },
		...bankInView({
			rules: setup.rules,
			cards: Record.map(
				{ brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19 },
				(count, resource) =>
					count - Array.reduce(view.seats, 0, (sum, seat) => sum + seat.hand[resource]),
			),
			deck: deckSize,
		}),
		seats: Array.map(view.seats, seat => ({
			id: seat.id,
			supply: seat.supply,
			handCount: Array.reduce(Resource.literals, 0, (sum, resource) => sum + seat.hand[resource]),
		})),
		settlements: view.settlements,
		roads: view.roads,
	}
}
