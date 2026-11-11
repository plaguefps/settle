import { Board, EdgeId, Resource, VertexId } from "@settle/game-model"
import { Array, Record, Result, Schema } from "effect"
import { SeatCount, SeatId, Setup, SetupGeneration, projectSetup } from "./setup"

export const GameRevision = Schema.Int.check(
	Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
).pipe(Schema.brand("GameRevision"))

export type GameRevision = typeof GameRevision.Type

export const Dice = Schema.Tuple([
	Schema.Literals([1, 2, 3, 4, 5, 6]),
	Schema.Literals([1, 2, 3, 4, 5, 6]),
])

export type Dice = typeof Dice.Type

export const TurnToken = Schema.Struct({
	generation: SetupGeneration,
	revision: GameRevision,
	seat: SeatId,
})

export type TurnToken = typeof TurnToken.Type

export const RollRequest = Schema.Struct({ expected: TurnToken })

export type RollRequest = typeof RollRequest.Type

export const GamePhase = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("awaiting-roll"), seat: SeatId }),
	Schema.Struct({ kind: Schema.Literal("roll-pending"), request: RollRequest }),
	Schema.Struct({
		kind: Schema.Literal("actions"),
		seat: SeatId,
		dice: Dice.check(Schema.makeFilter(dice => dice[0] + dice[1] !== 7)),
	}),
	Schema.Struct({
		kind: Schema.Literal("seven-paused"),
		seat: SeatId,
		dice: Dice.check(Schema.makeFilter(dice => dice[0] + dice[1] === 7)),
	}),
])

export type GamePhase = typeof GamePhase.Type

const HandFields = Schema.Record(
	Resource,
	Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 19 })),
)

const Hand = Schema.StructWithRest(HandFields, [Schema.Record(Schema.String, Schema.Unknown)])
	.check(Schema.makeFilter(hand => Record.keys(hand).length === Resource.literals.length))
	.pipe(Schema.decodeTo(HandFields))

const Snapshot = Schema.Struct({
	board: Board,
	seatCount: SeatCount,
	generation: SetupGeneration,
	revision: GameRevision,
	seats: Schema.Array(Schema.Struct({ id: SeatId, hand: Hand })).check(
		Schema.isBetweenLength(3, 4),
	),
	roads: Schema.Array(Schema.Struct({ edge: EdgeId, seat: SeatId })).check(
		Schema.isBetweenLength(6, 60),
	),
	buildings: Schema.Array(
		Schema.Struct({
			vertex: VertexId,
			seat: SeatId,
			kind: Schema.Literals(["settlement", "city"]),
		}),
	).check(Schema.isBetweenLength(6, 36)),
	phase: GamePhase,
})

type Snapshot = typeof Snapshot.Type

function isValidGame(snapshot: Snapshot): boolean {
	const { board, seats, roads, buildings, phase } = snapshot
	const roster = SeatId.literals.slice(0, snapshot.seatCount)

	if (
		seats.length !== roster.length ||
		!Array.every(seats, (seat, index) => seat.id === roster[index])
	)
		return false
	const active = (seat: SeatId) => roster.includes(seat)

	if (
		!Array.every(roads, road => active(road.seat)) ||
		!Array.every(buildings, building => active(building.seat))
	)
		return false

	if (phase.kind === "roll-pending") {
		const token = phase.request.expected

		if (
			!active(token.seat) ||
			token.generation !== snapshot.generation ||
			token.revision !== snapshot.revision
		)
			return false
	} else if (!active(phase.seat)) return false

	if (
		!Array.every(
			Resource.literals,
			resource => Array.reduce(seats, 0, (sum, seat) => sum + seat.hand[resource]) <= 19,
		)
	)
		return false

	if (
		Array.some(
			roads,
			(road, index) =>
				!Array.some(board.edges, edge => edge.id === road.edge) ||
				Array.some(roads.slice(0, index), other => other.edge === road.edge),
		)
	)
		return false

	if (
		Array.some(
			buildings,
			(building, index) =>
				!Array.some(board.vertices, vertex => vertex.id === building.vertex) ||
				Array.some(buildings.slice(0, index), other => other.vertex === building.vertex),
		)
	)
		return false

	if (
		Array.some(
			board.edges,
			edge =>
				Array.filter(buildings, building => edge.vertices.includes(building.vertex)).length > 1,
		)
	)
		return false

	if (
		!Array.every(buildings, building =>
			Array.some(
				roads,
				road =>
					road.seat === building.seat &&
					Array.some(
						board.edges,
						edge => edge.id === road.edge && edge.vertices.includes(building.vertex),
					),
			),
		)
	)
		return false

	return Array.every(seats, seat => {
		const owned = Array.filter(buildings, building => building.seat === seat.id)
		const roadCount = Array.filter(roads, road => road.seat === seat.id).length

		return (
			owned.length >= 2 &&
			roadCount >= 2 &&
			roadCount <= 15 &&
			Array.filter(owned, building => building.kind === "settlement").length <= 5 &&
			Array.filter(owned, building => building.kind === "city").length <= 4
		)
	})
}

/** Normal-play authority. Bank and piece supplies are complements of hands and occupancy. */
export const Game = Snapshot.check(Schema.makeFilter<Snapshot>(isValidGame)).pipe(
	Schema.brand("Game"),
)

export type Game = typeof Game.Type

export const StartRejection = Schema.Struct({ kind: Schema.Literal("incomplete-setup") })

export type StartRejection = typeof StartRejection.Type

/** Transfers a completed setup without retaining its placement prefix. */
export const startGame = ({
	setup,
}: {
	readonly setup: Setup
}): Result.Result<Game, StartRejection> => {
	const view = projectSetup(setup)

	if (view.progress.kind !== "complete") return Result.fail({ kind: "incomplete-setup" })

	return Result.succeed(
		Game.make({
			board: setup.board,
			seatCount: setup.seatCount,
			generation: setup.generation,
			revision: GameRevision.make(0),
			seats: Array.map(view.seats, seat => ({ id: seat.id, hand: seat.hand })),
			roads: view.roads,
			buildings: Array.map(view.settlements, building => ({ ...building, kind: "settlement" })),
			phase: { kind: "awaiting-roll", seat: "A" },
		}),
	)
}
