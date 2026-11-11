import { Board, EdgeId, HexId, Resource, VertexId } from "@settle/game-model"
import { Array, Match, Option, pipe, Record, Result, Schema } from "effect"
import { SeatColor, seats } from "./roster"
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
	robber: HexId,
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

	if (!Array.some(board.hexes, hex => hex.id === snapshot.robber)) return false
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
			robber: setup.board.robber,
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

export const BuildTarget = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("road"), edge: EdgeId }),
	Schema.Struct({ kind: Schema.Literal("settlement"), vertex: VertexId }),
	Schema.Struct({ kind: Schema.Literal("city"), vertex: VertexId }),
])

export type BuildTarget = typeof BuildTarget.Type

export const BuildAttempt = Schema.Struct({
	kind: Schema.Literal("build"),
	expected: TurnToken,
	target: BuildTarget,
})

export type BuildAttempt = typeof BuildAttempt.Type

export const BuildingCosts = {
	road: { brick: 1, lumber: 1, wool: 0, grain: 0, ore: 0 },
	settlement: { brick: 1, lumber: 1, wool: 1, grain: 1, ore: 0 },
	city: { brick: 0, lumber: 0, wool: 0, grain: 2, ore: 3 },
} as const satisfies globalThis.Record<BuildTarget["kind"], typeof HandFields.Type>

export const TurnAttempt = Schema.Union([RollAttempt, EndTurnAttempt, BuildAttempt])

export type TurnAttempt = typeof TurnAttempt.Type

export const TurnRejection = Schema.Struct({
	kind: Schema.Literals([
		"stale-token",
		"wrong-seat",
		"wrong-phase",
		"revision-exhausted",
		"unknown-edge",
		"unknown-vertex",
		"occupied-edge",
		"occupied-vertex",
		"distance",
		"disconnected",
		"not-owned-settlement",
		"unaffordable",
		"piece-supply",
	]),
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

function rejectBuild(game: Game, seat: SeatId, target: BuildTarget): Option.Option<TurnRejection> {
	const geometry = Match.value(target).pipe(
		Match.when({ kind: "road" }, target => {
			const edge = Array.findFirst(game.board.edges, edge => edge.id === target.edge)

			if (Option.isNone(edge)) return Option.some<TurnRejection>({ kind: "unknown-edge" })

			if (Array.some(game.roads, road => road.edge === target.edge))
				return Option.some<TurnRejection>({ kind: "occupied-edge" })

			const connected = Array.some(edge.value.vertices, vertex => {
				const building = Array.findFirst(game.buildings, building => building.vertex === vertex)

				if (Option.isSome(building)) return building.value.seat === seat

				return Array.some(
					game.roads,
					road =>
						road.seat === seat &&
						Array.some(
							game.board.edges,
							incident => incident.id === road.edge && incident.vertices.includes(vertex),
						),
				)
			})

			return connected
				? Option.none<TurnRejection>()
				: Option.some<TurnRejection>({ kind: "disconnected" })
		}),
		Match.when({ kind: "settlement" }, target => {
			if (!Array.some(game.board.vertices, vertex => vertex.id === target.vertex))
				return Option.some<TurnRejection>({ kind: "unknown-vertex" })

			if (Array.some(game.buildings, building => building.vertex === target.vertex))
				return Option.some<TurnRejection>({ kind: "occupied-vertex" })

			if (
				Array.some(
					game.board.edges,
					edge =>
						edge.vertices.includes(target.vertex) &&
						Array.some(game.buildings, building => edge.vertices.includes(building.vertex)),
				)
			)
				return Option.some<TurnRejection>({ kind: "distance" })

			if (
				!Array.some(
					game.roads,
					road =>
						road.seat === seat &&
						Array.some(
							game.board.edges,
							edge => edge.id === road.edge && edge.vertices.includes(target.vertex),
						),
				)
			)
				return Option.some<TurnRejection>({ kind: "disconnected" })

			return Option.none<TurnRejection>()
		}),
		Match.when({ kind: "city" }, target => {
			if (!Array.some(game.board.vertices, vertex => vertex.id === target.vertex))
				return Option.some<TurnRejection>({ kind: "unknown-vertex" })

			return Array.some(
				game.buildings,
				building =>
					building.vertex === target.vertex &&
					building.seat === seat &&
					building.kind === "settlement",
			)
				? Option.none<TurnRejection>()
				: Option.some<TurnRejection>({ kind: "not-owned-settlement" })
		}),
		Match.exhaustive,
	)

	if (Option.isSome(geometry)) return geometry

	const used =
		target.kind === "road"
			? Array.filter(game.roads, road => road.seat === seat).length
			: Array.filter(
					game.buildings,
					building => building.seat === seat && building.kind === target.kind,
				).length

	const limit = { road: 15, settlement: 5, city: 4 }[target.kind]

	if (used >= limit) return Option.some({ kind: "piece-supply" })
	const player = Option.getOrThrow(Array.findFirst(game.seats, player => player.id === seat))

	if (
		Array.some(
			Resource.literals,
			resource => player.hand[resource] < BuildingCosts[target.kind][resource],
		)
	)
		return Option.some({ kind: "unaffordable" })

	return Option.none()
}

function build(game: Game, attempt: BuildAttempt, revision: GameRevision): Game {
	const { target } = attempt

	const seats = Array.map(game.seats, seat => {
		if (seat.id !== attempt.expected.seat) return seat
		const hand = { ...seat.hand }

		for (const resource of Resource.literals) hand[resource] -= BuildingCosts[target.kind][resource]

		return { ...seat, hand }
	})

	const occupancy = Match.value(target).pipe(
		Match.when({ kind: "road" }, target => ({
			roads: [...game.roads, { edge: target.edge, seat: attempt.expected.seat }],
			buildings: game.buildings,
		})),
		Match.when({ kind: "settlement" }, target => ({
			roads: game.roads,
			buildings: [
				...game.buildings,
				{ vertex: target.vertex, seat: attempt.expected.seat, kind: target.kind },
			],
		})),
		Match.when({ kind: "city" }, target => ({
			roads: game.roads,
			buildings: Array.map(game.buildings, building =>
				building.vertex === target.vertex ? { ...building, kind: target.kind } : building,
			),
		})),
		Match.exhaustive,
	)

	return Game.make({ ...game, ...occupancy, seats, revision })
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
	const requiredRevisionIncrements = attempt.kind === "roll" ? 2 : 1

	if (game.revision > Number.MAX_SAFE_INTEGER - requiredRevisionIncrements)
		return { kind: "rejected", reason: { kind: "revision-exhausted" } }
	const revision = GameRevision.make(game.revision + 1)

	if (attempt.kind === "build") {
		const rejection = rejectBuild(game, attempt.expected.seat, attempt.target)

		if (Option.isSome(rejection)) return { kind: "rejected", reason: rejection.value }

		return { kind: "accepted", game: build(game, attempt, revision) }
	}

	const phase: GamePhase = Match.value(attempt).pipe(
		Match.when(
			{ kind: "roll" },
			attempt =>
				({
					kind: "roll-pending",
					request: { expected: { ...attempt.expected, revision } },
				}) satisfies GamePhase,
		),
		Match.when(
			{ kind: "end-turn" },
			attempt =>
				({
					kind: "awaiting-roll",
					seat: (
						{
							A: "B",
							B: "C",
							C: game.seatCount === 4 ? "D" : "A",
							D: "A",
						} satisfies globalThis.Record<SeatId, SeatId>
					)[attempt.expected.seat],
				}) satisfies GamePhase,
		),
		Match.exhaustive,
	)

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
			if (
				hex.id === game.robber ||
				hex.face.terrain === "desert" ||
				hex.face.number !== dice[0] + dice[1]
			)
				continue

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

const AvailableTurn = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("awaiting-roll"), roll: RollAttempt }),
	Schema.Struct({ kind: Schema.Literal("roll-pending"), request: RollRequest }),
	Schema.Struct({
		kind: Schema.Literal("actions"),
		builds: Schema.Array(BuildAttempt),
		endTurn: EndTurnAttempt,
	}),
	Schema.Struct({ kind: Schema.Literal("seven-paused"), dice: Dice }),
	Schema.Struct({
		kind: Schema.Literal("unavailable"),
		reason: Schema.Literal("revision-exhausted"),
	}),
])

export const GameView = Schema.Struct({
	robber: HexId,
	generation: SetupGeneration,
	revision: GameRevision,
	phase: GamePhase,
	turn: AvailableTurn,
	roads: Snapshot.fields.roads,
	buildings: Snapshot.fields.buildings,
	bank: Hand,
	seats: Schema.Array(
		Schema.Struct({
			id: SeatId,
			color: SeatColor,
			hand: Hand,
			supply: Schema.Struct({
				settlements: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 })),
				roads: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 15 })),
				cities: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 4 })),
			}),
		}),
	).check(Schema.isBetweenLength(3, 4)),
})

export type GameView = typeof GameView.Type

export const projectGame = ({ game }: { readonly game: Game }): GameView => {
	const { phase } = game

	const turn = Match.value(phase).pipe(
		Match.when(
			{ kind: "roll-pending" },
			phase => ({ kind: phase.kind, request: phase.request }) satisfies GameView["turn"],
		),
		Match.when(
			{ kind: "seven-paused" },
			phase => ({ kind: phase.kind, dice: phase.dice }) satisfies GameView["turn"],
		),
		Match.when({ kind: "awaiting-roll" }, phase => {
			if (game.revision > Number.MAX_SAFE_INTEGER - 2)
				return { kind: "unavailable", reason: "revision-exhausted" } satisfies GameView["turn"]

			return {
				kind: phase.kind,
				roll: {
					kind: "roll",
					expected: { generation: game.generation, revision: game.revision, seat: phase.seat },
				},
			} satisfies GameView["turn"]
		}),
		Match.when({ kind: "actions" }, phase => {
			if (game.revision === Number.MAX_SAFE_INTEGER)
				return { kind: "unavailable", reason: "revision-exhausted" } satisfies GameView["turn"]

			const expected: TurnToken = {
				generation: game.generation,
				revision: game.revision,
				seat: phase.seat,
			}

			const targets: readonly BuildTarget[] = [
				...Array.map(
					game.board.edges,
					edge => ({ kind: "road", edge: edge.id }) satisfies BuildTarget,
				),
				...Array.flatMap(
					game.board.vertices,
					vertex =>
						[
							{ kind: "settlement", vertex: vertex.id },
							{ kind: "city", vertex: vertex.id },
						] satisfies BuildTarget[],
				),
			]

			const builds = pipe(
				targets,
				Array.filter(target => Option.isNone(rejectBuild(game, phase.seat, target))),
				Array.map(target => ({ kind: "build", expected, target }) satisfies BuildAttempt),
			)

			return {
				kind: phase.kind,
				builds,
				endTurn: { kind: "end-turn", expected },
			} satisfies GameView["turn"]
		}),
		Match.exhaustive,
	)

	const bank = { lumber: 19, wool: 19, grain: 19, brick: 19, ore: 19 }

	for (const seat of game.seats)
		for (const resource of Resource.literals) bank[resource] -= seat.hand[resource]

	return GameView.make({
		robber: game.robber,
		generation: game.generation,
		revision: game.revision,
		phase,
		turn,
		bank,
		roads: game.roads,
		buildings: game.buildings,
		seats: Array.map(game.seats, seat => ({
			...seat,
			color: Option.getOrThrow(Array.findFirst(seats, player => player.id === seat.id)).color,
			supply: {
				roads: 15 - Array.filter(game.roads, road => road.seat === seat.id).length,
				settlements:
					5 -
					Array.filter(
						game.buildings,
						building => building.seat === seat.id && building.kind === "settlement",
					).length,
				cities:
					4 -
					Array.filter(
						game.buildings,
						building => building.seat === seat.id && building.kind === "city",
					).length,
			},
		})),
	})
}
