import { Board, EdgeId, Resource, VertexId } from "@settle/game-model"
import { Array, Option, Record, Result, Schema } from "effect"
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

export const RollAttempt = Schema.Struct({ kind: Schema.Literal("roll"), expected: TurnToken })

export type RollAttempt = typeof RollAttempt.Type

export const EndTurnAttempt = Schema.Struct({
	kind: Schema.Literal("end-turn"),
	expected: TurnToken,
})

export type EndTurnAttempt = typeof EndTurnAttempt.Type

export const TurnAttempt = Schema.Union([RollAttempt, EndTurnAttempt])

export type TurnAttempt = typeof TurnAttempt.Type

export const TurnRejection = Schema.Struct({
	kind: Schema.Literals(["stale-token", "wrong-seat", "wrong-phase", "revision-exhausted"]),
})

export type TurnRejection = typeof TurnRejection.Type

export const TurnResult = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("accepted"), game: Game }),
	Schema.Struct({ kind: Schema.Literal("rejected"), reason: TurnRejection }),
])

export type TurnResult = typeof TurnResult.Type

function rejectToken(game: Game, expected: TurnToken): Result.Result<true, TurnRejection> {
	if (expected.generation !== game.generation || expected.revision !== game.revision)
		return Result.fail({ kind: "stale-token" })

	const seat =
		game.phase.kind === "roll-pending" ? game.phase.request.expected.seat : game.phase.seat

	if (expected.seat !== seat) return Result.fail({ kind: "wrong-seat" })

	return Result.succeed(true)
}

export const attemptTurn = ({
	game,
	attempt,
}: {
	readonly game: Game
	readonly attempt: TurnAttempt
}): TurnResult => {
	const token = rejectToken(game, attempt.expected)

	if (Result.isFailure(token)) return { kind: "rejected", reason: token.failure }
	const requiredPhase = attempt.kind === "roll" ? "awaiting-roll" : "actions"

	if (game.phase.kind !== requiredPhase)
		return { kind: "rejected", reason: { kind: "wrong-phase" } }
	// A pending roll must leave capacity for either completion path.
	const capacity = attempt.kind === "roll" ? 2 : 1

	if (game.revision > Number.MAX_SAFE_INTEGER - capacity)
		return { kind: "rejected", reason: { kind: "revision-exhausted" } }
	const revision = GameRevision.make(game.revision + 1)

	const phase: GamePhase =
		attempt.kind === "roll"
			? {
					kind: "roll-pending",
					request: { expected: { ...attempt.expected, revision } },
				}
			: {
					kind: "awaiting-roll",
					seat: (
						{
							A: "B",
							B: "C",
							C: game.seatCount === 4 ? "D" : "A",
							D: "A",
						} satisfies globalThis.Record<SeatId, SeatId>
					)[attempt.expected.seat],
				}

	return { kind: "accepted", game: Game.make({ ...game, revision, phase }) }
}

const terrainResource = {
	forest: "lumber",
	pasture: "wool",
	fields: "grain",
	hills: "brick",
	mountains: "ore",
} satisfies globalThis.Record<
	Exclude<Board["hexes"][number]["face"]["terrain"], "desert">,
	Resource
>

function produce(game: Game, dice: Dice): Game["seats"] {
	const claims = Array.map(game.seats, seat => {
		const hand = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

		for (const hex of game.board.hexes) {
			if (hex.face.terrain === "desert" || hex.face.number !== dice[0] + dice[1]) continue

			for (const building of game.buildings) {
				if (building.seat === seat.id && hex.vertices.includes(building.vertex))
					hand[terrainResource[hex.face.terrain]] += building.kind === "city" ? 2 : 1
			}
		}

		return { id: seat.id, hand }
	})

	return Array.map(game.seats, seat => {
		const hand = { ...seat.hand }

		for (const resource of Resource.literals) {
			const entitled = Array.filter(claims, claim => claim.hand[resource] > 0)
			const demand = Array.reduce(entitled, 0, (sum, claim) => sum + claim.hand[resource])

			const remaining =
				19 - Array.reduce(game.seats, 0, (sum, player) => sum + player.hand[resource])

			const own = Array.reduce(
				entitled,
				0,
				(sum, claim) => sum + (claim.id === seat.id ? claim.hand[resource] : 0),
			)

			if (remaining >= demand || entitled.length === 1) hand[resource] += Math.min(remaining, own)
		}

		return { ...seat, hand }
	})
}

function completeRoll(game: Game, request: RollRequest, dice: Option.Option<Dice>): TurnResult {
	const token = rejectToken(game, request.expected)

	if (Result.isFailure(token)) return { kind: "rejected", reason: token.failure }

	if (game.phase.kind !== "roll-pending")
		return { kind: "rejected", reason: { kind: "wrong-phase" } }

	if (game.revision === Number.MAX_SAFE_INTEGER)
		return { kind: "rejected", reason: { kind: "revision-exhausted" } }
	const seat = request.expected.seat

	const phase: GamePhase = Option.match(dice, {
		onNone: () => ({ kind: "awaiting-roll", seat }),
		onSome: rolled => ({
			kind: rolled[0] + rolled[1] === 7 ? "seven-paused" : "actions",
			seat,
			dice: rolled,
		}),
	})

	const seats = Option.match(dice, {
		onNone: () => game.seats,
		onSome: rolled => (rolled[0] + rolled[1] === 7 ? game.seats : produce(game, rolled)),
	})

	return {
		kind: "accepted",
		game: Game.make({ ...game, revision: GameRevision.make(game.revision + 1), phase, seats }),
	}
}

export const resolveRoll = ({
	game,
	request,
	dice,
}: {
	readonly game: Game
	readonly request: RollRequest
	readonly dice: Dice
}): TurnResult => completeRoll(game, request, Option.some(dice))

export const failRoll = ({
	game,
	request,
}: {
	readonly game: Game
	readonly request: RollRequest
}): TurnResult => completeRoll(game, request, Option.none())
