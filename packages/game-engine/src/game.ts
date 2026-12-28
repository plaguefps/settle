import { Board, EdgeId, HexId, Resource, VertexId } from "@settle/game-model"
import { Array, Effect, Match, Option, pipe, Record, Result, Schema } from "effect"
import { bankInView, BankPiles } from "./bank"
import {
	ActionCard,
	CardCollection,
	DevelopmentCard,
	DevelopmentDeck,
	DevelopmentHand,
	completeDeck,
} from "./development"
import { SeatColor, seats } from "./roster"
import { GameRules, spared, standardRules } from "./rules"
import { SeatCount, SeatId, Setup, SetupGeneration, projectSetup } from "./setup"

type GameInput = { readonly game: Game }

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

export { DevelopmentCard, DevelopmentDeck, standardDeck } from "./development"

export const DeckRequest = Schema.Struct({ expected: TurnToken })

export type DeckRequest = typeof DeckRequest.Type

export const RollRequest = Schema.Struct({ expected: TurnToken })

export type RollRequest = typeof RollRequest.Type

export const CardCount = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 95 }))

export type CardCount = typeof CardCount.Type

export const TheftIndex = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 94 })).pipe(
	Schema.brand("TheftIndex"),
)

export type TheftIndex = typeof TheftIndex.Type

export const TheftRequest = Schema.Struct({
	expected: TurnToken,
	victim: SeatId,
	cardCount: CardCount,
})

export type TheftRequest = typeof TheftRequest.Type

const HandFields = Schema.Record(
	Resource,
	Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 19 })),
)

export const CardVector = Schema.StructWithRest(HandFields, [
	Schema.Record(Schema.String, Schema.Unknown),
])
	.check(Schema.makeFilter(hand => Record.keys(hand).length === Resource.literals.length))
	.pipe(Schema.decodeTo(HandFields))

export type CardVector = typeof CardVector.Type

export const TradeTerms = Schema.Struct({ give: CardVector, receive: CardVector })

export type TradeTerms = typeof TradeTerms.Type

export const TradeAnswer = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("accepted") }),
	Schema.Struct({ kind: Schema.Literal("declined") }),
	Schema.Struct({ kind: Schema.Literal("countered"), terms: TradeTerms }),
])

export type TradeAnswer = typeof TradeAnswer.Type

export const TradeResponse = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("pending") }),
	Schema.Struct({ kind: Schema.Literal("accepted") }),
	Schema.Struct({ kind: Schema.Literal("declined") }),
	Schema.Struct({ kind: Schema.Literal("countered"), terms: TradeTerms }),
])

export type TradeResponse = typeof TradeResponse.Type

export const SeatTradeResponse = Schema.Struct({
	seat: SeatId,
	response: TradeResponse,
})

export type SeatTradeResponse = typeof SeatTradeResponse.Type

export const TradeOffer = Schema.Struct({
	from: SeatId,
	terms: TradeTerms,
	openedRevision: GameRevision,
	responses: Schema.Array(SeatTradeResponse),
})

export type TradeOffer = typeof TradeOffer.Type

export const TurnTiming = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("before-roll") }),
	Schema.Struct({ kind: Schema.Literal("after-roll"), dice: Dice }),
])

export type TurnTiming = typeof TurnTiming.Type

export const TurnFrame = Schema.Struct({
	seat: SeatId,
	timing: TurnTiming,
	actionCardUsed: Schema.Boolean,
})

export type TurnFrame = typeof TurnFrame.Type

/**
 * The discards a seven still waits on. Every owing seat discards at the same
 * time, in any order. `opened` is the game revision at which the seven opened
 * the window; every discard token in this window carries it, so one seat's
 * accepted discard does not make another owing seat's captured token stale.
 * `owing` lists the seats that have not discarded yet, in roster order.
 */
export const DiscardWindow = Schema.Struct({
	opened: GameRevision,
	owing: Schema.Array(SeatId).check(Schema.isBetweenLength(1, 4)),
})

export type DiscardWindow = typeof DiscardWindow.Type

export const Activity = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("free-roads"), remaining: Schema.Literals([1, 2]) }),
	Schema.Struct({ kind: Schema.Literal("ready"), offer: Schema.Option(TradeOffer) }),
	Schema.Struct({ kind: Schema.Literal("roll-pending"), request: RollRequest }),
	Schema.Struct({ kind: Schema.Literal("discarding"), window: DiscardWindow }),
	Schema.Struct({
		kind: Schema.Literal("moving-robber"),
		cause: Schema.Literals(["seven", "knight"]),
	}),
	Schema.Struct({
		kind: Schema.Literal("choosing-victim"),
		cause: Schema.Literals(["seven", "knight"]),
	}),
	Schema.Struct({
		kind: Schema.Literal("theft-pending"),
		cause: Schema.Literals(["seven", "knight"]),
		request: TheftRequest,
	}),
	Schema.Struct({
		kind: Schema.Literal("theft-failed"),
		cause: Schema.Literals(["seven", "knight"]),
		victim: SeatId,
	}),
])

export type Activity = typeof Activity.Type

export const GameProgress = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("deck-pending"), turn: TurnFrame, request: DeckRequest }),
	Schema.Struct({ kind: Schema.Literal("deck-failed"), turn: TurnFrame }),
	Schema.Struct({
		kind: Schema.Literal("running"),
		turn: TurnFrame,
		remaining: CardCollection,
		activity: Activity,
	}),
	Schema.Struct({
		kind: Schema.Literal("finished"),
		winner: SeatId,
		turn: TurnFrame,
		remaining: CardCollection,
	}),
])

export type GameProgress = typeof GameProgress.Type

export const GameStatus = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("free-roads"), seat: SeatId }),
	Schema.Struct({ kind: Schema.Literal("terminal"), winner: SeatId }),
	Schema.Struct({ kind: Schema.Literal("awaiting-roll"), seat: SeatId }),
	Schema.Struct({
		kind: Schema.Literal("actions"),
		seat: SeatId,
		dice: Dice,
		offer: Schema.Option(TradeOffer),
	}),
	Schema.Struct({
		kind: Schema.Literal("discarding"),
		seat: SeatId,
		dice: Dice,
		/** Seats that still owe a discard, in roster order. Public: hand counts are public. */
		owing: Schema.Array(SeatId).check(Schema.isBetweenLength(1, 4)),
	}),
	Schema.Struct({
		kind: Schema.Literal("moving-robber"),
		seat: SeatId,
		timing: TurnTiming,
		cause: Schema.Literals(["seven", "knight"]),
	}),
	Schema.Struct({
		kind: Schema.Literal("choosing-victim"),
		seat: SeatId,
		timing: TurnTiming,
		cause: Schema.Literals(["seven", "knight"]),
	}),
])

export type GameStatus = typeof GameStatus.Type

const Hand = CardVector

const noCards: CardVector = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

const Snapshot = Schema.Struct({
	board: Board,
	/** Games stored before tables chose their rules have the usual ones. */
	rules: GameRules.pipe(Schema.withDecodingDefaultKey(Effect.succeed(standardRules))),
	robber: HexId,
	seatCount: SeatCount,
	generation: SetupGeneration,
	revision: GameRevision,
	seats: Schema.Array(
		Schema.Struct({ id: SeatId, hand: Hand, development: DevelopmentHand }),
	).check(Schema.isBetweenLength(3, 4)),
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
	awards: Schema.Struct({ longestRoad: Schema.Option(SeatId), largestArmy: Schema.Option(SeatId) }),
	progress: GameProgress,
})

type Snapshot = typeof Snapshot.Type

/** The public pieces that road lengths and bank rates follow from. A `PlayerView` carries them too. */
export type PublicPieces = Pick<Snapshot, "board" | "roads" | "buildings">

type RoadLengthInput = {
	readonly pieces: PublicPieces
	readonly seat: SeatId
}

/** The length of the seat's longest road: no edge twice, and not through another seat's building. */
export function roadLength({ pieces, seat }: RoadLengthInput): number {
	const edges = Array.filter(pieces.board.edges, edge =>
		Array.some(pieces.roads, road => road.seat === seat && road.edge === edge.id),
	)

	const blocked = (vertex: VertexId) =>
		Array.some(pieces.buildings, building => building.vertex === vertex && building.seat !== seat)

	const walk = (vertex: VertexId, used: number, length: number): number => {
		if (length > 0 && blocked(vertex)) return length
		let best = length

		for (const [index, edge] of edges.entries()) {
			const bit = 1 << index

			if ((used & bit) !== 0 || !edge.vertices.includes(vertex)) continue
			const next = edge.vertices[0] === vertex ? edge.vertices[1] : edge.vertices[0]
			best = Math.max(best, walk(next, used | bit, length + 1))
		}

		return best
	}

	return Array.reduce(edges, 0, (best, edge) =>
		Math.max(best, walk(edge.vertices[0], 0, 0), walk(edge.vertices[1], 0, 0)),
	)
}

function resolveRoadHolder(game: Snapshot): Option.Option<SeatId> {
	const lengths = Array.map(game.seats, seat => ({
		seat: seat.id,
		length: roadLength({ pieces: game, seat: seat.id }),
	}))

	const maximum = Math.max(5, ...Array.map(lengths, item => item.length))

	const leaders = Array.filter(lengths, item => item.length === maximum)
	const incumbent = game.awards.longestRoad

	if (Option.isSome(incumbent) && Array.some(leaders, item => item.seat === incumbent.value))
		return incumbent

	return leaders.length === 1 ? Option.map(Array.head(leaders), item => item.seat) : Option.none()
}

const buildingPoints = (game: Snapshot, seat: SeatId) =>
	Array.reduce(
		game.buildings,
		0,
		(sum, building) => sum + (building.seat === seat ? (building.kind === "city" ? 2 : 1) : 0),
	)

const points = (game: Snapshot, seat: SeatId) =>
	buildingPoints(game, seat) +
	(Option.contains(game.awards.longestRoad, seat) ? 2 : 0) +
	(Option.contains(game.awards.largestArmy, seat) ? 2 : 0)

const hiddenPoints = (game: Snapshot, seat: SeatId) =>
	Array.filter(
		[...player(game, seat).development.ready, ...player(game, seat).development.new],
		card => card === "victory-point",
	).length

function resolveArmyHolder(game: Snapshot): Option.Option<SeatId> {
	const armies = Array.map(game.seats, seat => ({
		seat: seat.id,
		size: Array.filter(seat.development.played, card => card === "knight").length,
	}))

	const maximum = Math.max(3, ...Array.map(armies, army => army.size))

	const leaders = Array.filter(armies, army => army.size === maximum)
	const incumbent = game.awards.largestArmy

	if (Option.isSome(incumbent) && Array.some(leaders, army => army.seat === incumbent.value))
		return incumbent

	return leaders.length === 1 ? Option.map(Array.head(leaders), army => army.seat) : Option.none()
}

function checkVictory(game: Snapshot): Snapshot {
	const { turn } = game.progress

	return (game.progress.kind === "running" || game.progress.kind === "finished") &&
		points(game, turn.seat) + hiddenPoints(game, turn.seat) >= game.rules.pointsToWin
		? {
				...game,
				progress: { kind: "finished", winner: turn.seat, turn, remaining: game.progress.remaining },
			}
		: game
}

function settleTransition(game: Snapshot): Game {
	const awards = { longestRoad: resolveRoadHolder(game), largestArmy: resolveArmyHolder(game) }

	return Game.make(checkVictory({ ...game, awards }))
}

const total = (hand: CardVector) =>
	Array.reduce(Resource.literals, 0, (sum, resource) => sum + hand[resource])

const player = (game: Snapshot, id: SeatId) =>
	// Game validation checks roster membership before this internal lookup.
	Option.getOrThrow(Array.findFirst(game.seats, seat => seat.id === id))

const capacity = (game: Snapshot, increments: number) =>
	game.revision <= Number.MAX_SAFE_INTEGER - increments

const continuation = (game: Snapshot) =>
	game.progress.turn.timing.kind === "before-roll" ? game.seatCount + 8 : 1

const rollReserve = (game: Snapshot) => game.seatCount + 8

const incrementsFor = (game: Snapshot, kind: TurnAttempt["kind"]) =>
	kind === "roll"
		? rollReserve(game)
		: kind === "propose-trade" || kind === "respond-trade"
			? 3
			: kind === "build" ||
				  kind === "maritime" ||
				  kind === "confirm-trade" ||
				  kind === "close-trade"
				? 2
				: kind === "retry-theft"
					? 2 + continuation(game)
					: 1

/** The seats with a settlement or a city on a hex. */
const seatsOn = (game: Snapshot, { vertices }: Board["hexes"][number]) =>
	Array.filter(game.seats, seat =>
		Array.some(
			game.buildings,
			building => building.seat === seat.id && vertices.includes(building.vertex),
		),
	)

/** The opponents beside the robber who hold a card to steal. A friendly robber never comes to a seat it spares. */
const victims = (game: Snapshot, roller: SeatId) =>
	Array.filter(
		Array.findFirst(game.board.hexes, hex => hex.id === game.robber).pipe(
			Option.match({ onNone: () => [], onSome: hex => seatsOn(game, hex) }),
		),
		seat => seat.id !== roller && total(seat.hand) > 0,
	)

/**
 * Where the robber may go: any other hex, but for one where it would block nobody but the seat that
 * moves it, and one beside a building of any seat that a friendly robber spares.
 */
const robberHexes = (game: Snapshot, roller: SeatId) =>
	Array.filter(game.board.hexes, hex => {
		const seats = seatsOn(game, hex)

		return (
			hex.id !== game.robber &&
			(seats.length === 0 || Array.some(seats, ({ id }) => id !== roller)) &&
			!Array.some(seats, ({ id }) => spared({ rules: game.rules, points: points(game, id) }))
		)
	})

/** Goes on with the turn when the robber is to move and no hex is open to it. It then stays where it is. */
const pastStuckRobber = (game: Game): Game =>
	game.progress.kind === "running" &&
	game.progress.activity.kind === "moving-robber" &&
	robberHexes(game, game.progress.turn.seat).length === 0
		? Game.make({
				...game,
				progress: { ...game.progress, activity: { kind: "ready", offer: Option.none() } },
			})
		: game

function activityFloor(game: Snapshot): number {
	const phase = game.progress.kind === "running" ? game.progress.activity : game.progress

	switch (phase.kind) {
		case "deck-pending":
			return 1
		case "free-roads":
			return phase.remaining + continuation(game)
		case "ready":
			return Option.isSome(phase.offer) ? 2 : 0
		case "roll-pending":
			return rollReserve(game) - 1
		case "discarding":
			// One increment per owing discard, then the robber move and its continuation.
			return phase.window.owing.length + 4
		case "moving-robber":
			return 3 + continuation(game)
		case "choosing-victim":
			return 2 + continuation(game)
		case "theft-pending":
			return 1 + continuation(game)
		default:
			return 0
	}
}

function isValidGame(snapshot: Snapshot): boolean {
	const { board, seats, roads, buildings, progress } = snapshot
	const phase = progress.kind === "running" ? progress.activity : progress
	const { turn } = progress

	if (progress.kind === "running" || progress.kind === "finished") {
		if (
			!completeDeck([
				...progress.remaining,
				...Array.flatMap(seats, seat => [
					...seat.development.ready,
					...seat.development.new,
					...seat.development.played,
				]),
			])
		)
			return false

		if (Array.some(seats, seat => seat.id !== turn.seat && seat.development.new.length > 0))
			return false
	} else {
		if (
			Array.some(
				seats,
				seat =>
					seat.development.ready.length +
						seat.development.new.length +
						seat.development.played.length >
					0,
			)
		)
			return false

		if (turn.seat !== "A" || turn.timing.kind !== "before-roll" || turn.actionCardUsed) return false

		if (
			progress.kind === "deck-pending" &&
			!Schema.toEquivalence(TurnToken)(progress.request.expected, {
				generation: snapshot.generation,
				revision: snapshot.revision,
				seat: "A",
			})
		)
			return false
	}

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
			token.seat !== turn.seat ||
			token.generation !== snapshot.generation ||
			token.revision !== snapshot.revision
		)
			return false
	}

	if (!active(turn.seat)) return false

	if (progress.kind === "finished" && progress.winner !== turn.seat) return false

	if (progress.kind === "running") {
		const activity = progress.activity

		if (activity.kind === "free-roads" || ("cause" in activity && activity.cause === "knight")) {
			const played = player(snapshot, turn.seat).development.played

			if (
				!turn.actionCardUsed ||
				!Option.contains(
					Array.last(played),
					activity.kind === "free-roads" ? "road-building" : "knight",
				)
			)
				return false
		}

		if (
			activity.kind === "free-roads" &&
			!Array.some(board.edges, edge =>
				Option.isNone(rejectBuild(snapshot, turn.seat, { kind: "road", edge: edge.id }, true)),
			)
		)
			return false

		if (activity.kind === "roll-pending" && turn.timing.kind !== "before-roll") return false

		if (activity.kind === "ready") {
			if (Option.isSome(activity.offer) && turn.timing.kind !== "after-roll") return false
		} else if (
			activity.kind !== "roll-pending" &&
			activity.kind !== "free-roads" &&
			(activity.kind === "discarding" || activity.cause === "seven") &&
			(turn.timing.kind !== "after-roll" || turn.timing.dice[0] + turn.timing.dice[1] !== 7)
		)
			return false
	}

	if (!capacity(snapshot, activityFloor(snapshot))) return false

	if (phase.kind === "ready" && Option.isSome(phase.offer)) {
		const offer = phase.offer.value
		const others = Array.filter(roster, seat => seat !== offer.from)

		if (
			offer.from !== turn.seat ||
			offer.openedRevision > snapshot.revision ||
			offer.responses.length !== others.length ||
			!Array.every(offer.responses, (entry, index) => entry.seat === others[index]) ||
			Array.every(offer.responses, entry => entry.response.kind === "declined") ||
			!validTerms(offer.terms) ||
			!holds(player(snapshot, offer.from).hand, offer.terms.give) ||
			!Array.every(
				offer.responses,
				entry => entry.response.kind !== "countered" || validTerms(entry.response.terms),
			)
		)
			return false
	}

	if (phase.kind === "discarding") {
		const { opened, owing } = phase.window

		if (
			!Array.every(
				owing,
				(id, index) =>
					active(id) &&
					total(player(snapshot, id).hand) > snapshot.rules.cardLimit &&
					// Short-circuiting excludes index zero before reading the preceding owing seat.
					(index === 0 || roster.indexOf(id) > roster.indexOf(Array.getUnsafe(owing, index - 1))),
			)
		)
			return false

		// Only discards advance the revision inside a window, and each seat discards at most once.
		if (opened > snapshot.revision || snapshot.revision - opened + owing.length > roster.length)
			return false
	}

	if (phase.kind === "choosing-victim" && victims(snapshot, turn.seat).length === 0) return false

	if (phase.kind === "theft-pending" || phase.kind === "theft-failed") {
		const victim = phase.kind === "theft-pending" ? phase.request.victim : phase.victim

		if (!Array.some(victims(snapshot, turn.seat), seat => seat.id === victim)) return false

		if (phase.kind === "theft-pending") {
			const request = phase.request

			if (
				request.expected.generation !== snapshot.generation ||
				request.expected.revision !== snapshot.revision ||
				request.expected.seat !== turn.seat ||
				request.cardCount !== total(player(snapshot, victim).hand)
			)
				return false
		}
	}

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

	if (Array.some(seats, seat => Array.filter(roads, road => road.seat === seat.id).length > 15))
		return false
	const holder = snapshot.awards.longestRoad

	if (Option.isSome(holder) && !active(holder.value)) return false

	if (!Option.makeEquivalence<SeatId>((a, b) => a === b)(holder, resolveRoadHolder(snapshot)))
		return false

	if (
		!Option.makeEquivalence<SeatId>((a, b) => a === b)(
			snapshot.awards.largestArmy,
			resolveArmyHolder(snapshot),
		)
	)
		return false

	if (
		phase.kind === "finished" &&
		points(snapshot, phase.winner) + hiddenPoints(snapshot, phase.winner) <
			snapshot.rules.pointsToWin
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

type StartGameInput = { readonly setup: Setup }

/** Transfers a completed setup without retaining its placement prefix. */
export const startGame = ({ setup }: StartGameInput): Result.Result<Game, StartRejection> => {
	const view = projectSetup(setup)

	if (view.progress.kind !== "complete") return Result.fail({ kind: "incomplete-setup" })

	return Result.succeed(
		Game.make({
			board: setup.board,
			rules: setup.rules,
			robber: setup.board.robber,
			seatCount: setup.seatCount,
			generation: setup.generation,
			revision: GameRevision.make(0),
			seats: Array.map(view.seats, seat => ({
				id: seat.id,
				hand: seat.hand,
				development: { ready: [], new: [], played: [] },
			})),
			roads: view.roads,
			buildings: Array.map(view.settlements, building => ({ ...building, kind: "settlement" })),
			awards: { longestRoad: Option.none(), largestArmy: Option.none() },
			progress: {
				kind: "deck-pending",
				request: {
					expected: { generation: setup.generation, revision: GameRevision.make(0), seat: "A" },
				},
				turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
			},
		}),
	)
}

export const RollAttempt = Schema.Struct({ kind: Schema.Literal("roll"), expected: TurnToken })

export type RollAttempt = typeof RollAttempt.Type

export const MaritimeAttempt = Schema.Struct({
	kind: Schema.Literal("maritime"),
	expected: TurnToken,
	terms: TradeTerms,
})

export type MaritimeAttempt = typeof MaritimeAttempt.Type

export const ProposeTradeAttempt = Schema.Struct({
	kind: Schema.Literal("propose-trade"),
	expected: TurnToken,
	terms: TradeTerms,
})

export type ProposeTradeAttempt = typeof ProposeTradeAttempt.Type

export const RespondTradeAttempt = Schema.Struct({
	kind: Schema.Literal("respond-trade"),
	expected: TurnToken,
	response: TradeAnswer,
})

export type RespondTradeAttempt = typeof RespondTradeAttempt.Type

export const ConfirmTradeAttempt = Schema.Struct({
	kind: Schema.Literal("confirm-trade"),
	expected: TurnToken,
	partner: SeatId,
	terms: TradeTerms,
})

export type ConfirmTradeAttempt = typeof ConfirmTradeAttempt.Type

export const CloseTradeAttempt = Schema.Struct({
	kind: Schema.Literal("close-trade"),
	expected: TurnToken,
})

export type CloseTradeAttempt = typeof CloseTradeAttempt.Type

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

export const DiscardAttempt = Schema.Struct({
	kind: Schema.Literal("discard"),
	expected: TurnToken,
	cards: CardVector,
})

export type DiscardAttempt = typeof DiscardAttempt.Type

export const MoveRobberAttempt = Schema.Struct({
	kind: Schema.Literal("move-robber"),
	expected: TurnToken,
	target: Schema.Struct({ kind: Schema.Literal("hex"), hex: HexId }),
})

export type MoveRobberAttempt = typeof MoveRobberAttempt.Type

export const ChooseVictimAttempt = Schema.Struct({
	kind: Schema.Literal("choose-victim"),
	expected: TurnToken,
	victim: SeatId,
})

export type ChooseVictimAttempt = typeof ChooseVictimAttempt.Type

export const RetryTheftAttempt = Schema.Struct({
	kind: Schema.Literal("retry-theft"),
	expected: TurnToken,
})

export type RetryTheftAttempt = typeof RetryTheftAttempt.Type

export const RetryDeckAttempt = Schema.Struct({
	kind: Schema.Literal("retry-deck"),
	expected: TurnToken,
})

export const BuyDevelopmentAttempt = Schema.Struct({
	kind: Schema.Literal("buy-development"),
	expected: TurnToken,
})

export const PlayDevelopmentAttempt = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("play-knight"), expected: TurnToken }),
	Schema.Struct({ kind: Schema.Literal("play-road-building"), expected: TurnToken }),
	Schema.Struct({
		kind: Schema.Literal("play-year-of-plenty"),
		expected: TurnToken,
		cards: CardVector,
	}),
	Schema.Struct({ kind: Schema.Literal("play-monopoly"), expected: TurnToken, resource: Resource }),
])

export type PlayDevelopmentAttempt = typeof PlayDevelopmentAttempt.Type

export const FreeRoadAttempt = Schema.Struct({
	kind: Schema.Literal("free-road"),
	expected: TurnToken,
	edge: EdgeId,
})

export type FreeRoadAttempt = typeof FreeRoadAttempt.Type

export const TurnAttempt = Schema.Union([
	RetryDeckAttempt,
	BuyDevelopmentAttempt,
	PlayDevelopmentAttempt,
	FreeRoadAttempt,
	RollAttempt,
	ProposeTradeAttempt,
	RespondTradeAttempt,
	ConfirmTradeAttempt,
	CloseTradeAttempt,
	MaritimeAttempt,
	EndTurnAttempt,
	BuildAttempt,
	DiscardAttempt,
	MoveRobberAttempt,
	ChooseVictimAttempt,
	RetryTheftAttempt,
])

export type TurnAttempt = typeof TurnAttempt.Type

export const TurnRejection = Schema.Struct({
	kind: Schema.Literals([
		"invalid-development",
		"deck-empty",
		"invalid-trade",
		"invalid-participant",
		"negotiation-busy",
		"no-active-negotiation",
		"same-resource",
		"bank-shortage",
		"invalid-discard",
		"invalid-hex",
		"invalid-victim",
		"invalid-request",
		"invalid-index",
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

	if (expected.seat !== game.progress.turn.seat) return Result.fail({ kind: "wrong-seat" })

	return Result.succeed(true)
}

function rejectBuild(
	game: Snapshot,
	seat: SeatId,
	target: BuildTarget,
	free = false,
): Option.Option<TurnRejection> {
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

	if (free) return Option.none()
	// Build attempts reach this lookup only after active-seat validation.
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

	return settleTransition({ ...game, ...occupancy, seats, revision })
}

type BestRatesInput = {
	readonly pieces: Pick<PublicPieces, "board" | "buildings">
	readonly seat: SeatId
}

/** How many cards of each resource the bank takes from the seat for one, from the ports it has. */
export function bestRates({
	pieces,
	seat,
}: BestRatesInput): globalThis.Record<Resource, 2 | 3 | 4> {
	const rates: globalThis.Record<Resource, 2 | 3 | 4> = {
		lumber: 4,
		wool: 4,
		grain: 4,
		brick: 4,
		ore: 4,
	}

	for (const port of pieces.board.ports) {
		// Generated ports reference board edges; a missing edge means corrupt board topology.
		const edge = Option.getOrThrow(
			Array.findFirst(pieces.board.edges, edge => edge.id === port.edge),
		)

		if (
			!Array.some(
				pieces.buildings,
				building => building.seat === seat && edge.vertices.includes(building.vertex),
			)
		)
			continue

		for (const resource of Resource.literals) {
			if (port.trade.kind === "generic") rates[resource] = rates[resource] === 2 ? 2 : 3
			else if (port.trade.resource === resource) rates[resource] = 2
		}
	}

	return rates
}

/** How many of each resource the bank takes from a seat for one card. */
export const BankRates = Schema.Record(Resource, Schema.Literals([2, 3, 4]))

export type BankRates = typeof BankRates.Type

type BankPaysInput = {
	readonly rates: BankRates
	readonly give: CardVector
}

/**
 * How many cards the bank pays for `give` at `rates`, or none when some
 * resource is not a multiple of its rate. Several exchanges stack into one:
 * at 3:1, three brick and three ore buy two cards.
 */
export const bankPays = ({ rates, give }: BankPaysInput): Option.Option<number> =>
	Array.every(Resource.literals, resource => give[resource] % rates[resource] === 0)
		? Option.some(
				Array.reduce(
					Resource.literals,
					0,
					(sum, resource) => sum + give[resource] / rates[resource],
				),
			)
		: Option.none()

function rejectMaritime(
	game: Game,
	{ expected, terms }: MaritimeAttempt,
): Option.Option<TurnRejection> {
	const { give, receive } = terms

	if (Array.some(Resource.literals, resource => give[resource] > 0 && receive[resource] > 0))
		return Option.some({ kind: "same-resource" })

	if (!holds(player(game, expected.seat).hand, give)) return Option.some({ kind: "unaffordable" })

	if (
		!validTerms(terms) ||
		!Option.contains(
			bankPays({ rates: bestRates({ pieces: game, seat: expected.seat }), give }),
			total(receive),
		)
	)
		return Option.some({ kind: "invalid-trade" })

	if (!holds(bankOf(game), receive)) return Option.some({ kind: "bank-shortage" })

	return Option.none()
}

type AttemptTurnInput = {
	readonly game: Game
	readonly attempt: TurnAttempt
}

export const attemptTurn = ({ game, attempt }: AttemptTurnInput): TurnResult => {
	if (attempt.kind === "retry-deck") {
		const token = rejectToken(game, attempt.expected)

		if (Result.isFailure(token)) return { kind: "rejected", reason: token.failure }

		if (game.progress.kind !== "deck-failed")
			return { kind: "rejected", reason: { kind: "wrong-phase" } }

		if (!capacity(game, 2)) return { kind: "rejected", reason: { kind: "revision-exhausted" } }
		const revision = GameRevision.make(game.revision + 1)

		return {
			kind: "accepted",
			game: Game.make({
				...game,
				revision,
				progress: {
					kind: "deck-pending",
					turn: game.progress.turn,
					request: { expected: { ...attempt.expected, revision } },
				},
			}),
		}
	}

	if (game.progress.kind !== "running") return { kind: "rejected", reason: { kind: "wrong-phase" } }

	if (
		attempt.kind === "buy-development" ||
		attempt.kind === "play-knight" ||
		attempt.kind === "play-road-building" ||
		attempt.kind === "play-year-of-plenty" ||
		attempt.kind === "play-monopoly" ||
		attempt.kind === "free-road"
	)
		return developmentAttempt(game, attempt)

	const negotiation =
		attempt.kind === "propose-trade" ||
		attempt.kind === "respond-trade" ||
		attempt.kind === "confirm-trade" ||
		attempt.kind === "close-trade"

	if (negotiation) return trade(game, attempt)

	const { turn, activity } = game.progress

	if (activity.kind === "ready" && Option.isSome(activity.offer))
		return { kind: "rejected", reason: { kind: "negotiation-busy" } }

	if (attempt.kind === "discard" && activity.kind === "discarding")
		return discard(game, game.progress, activity.window, attempt)
	const token = rejectToken(game, attempt.expected)

	if (Result.isFailure(token)) return { kind: "rejected", reason: token.failure }

	const requiredActivity = {
		roll: "ready",
		build: "ready",
		maritime: "ready",
		"end-turn": "ready",
		discard: "discarding",
		"move-robber": "moving-robber",
		"choose-victim": "choosing-victim",
		"retry-theft": "theft-failed",
	}[attempt.kind]

	if (
		activity.kind !== requiredActivity ||
		(activity.kind === "ready" &&
			turn.timing.kind !== (attempt.kind === "roll" ? "before-roll" : "after-roll"))
	)
		return { kind: "rejected", reason: { kind: "wrong-phase" } }

	const requiredRevisionIncrements = incrementsFor(game, attempt.kind)

	if (game.revision > Number.MAX_SAFE_INTEGER - requiredRevisionIncrements)
		return { kind: "rejected", reason: { kind: "revision-exhausted" } }
	const revision = GameRevision.make(game.revision + 1)

	if (
		attempt.kind === "move-robber" ||
		attempt.kind === "choose-victim" ||
		attempt.kind === "retry-theft"
	)
		return sevenAttempt(game, attempt, revision)

	if (attempt.kind === "build") {
		const rejection = rejectBuild(game, attempt.expected.seat, attempt.target)

		if (Option.isSome(rejection)) return { kind: "rejected", reason: rejection.value }

		return { kind: "accepted", game: build(game, attempt, revision) }
	}

	if (attempt.kind === "maritime") {
		const rejection = rejectMaritime(game, attempt)

		if (Option.isSome(rejection)) return { kind: "rejected", reason: rejection.value }
		const { give, receive } = attempt.terms

		const seats = Array.map(game.seats, seat =>
			seat.id !== attempt.expected.seat
				? seat
				: {
						...seat,
						hand: Record.map(
							seat.hand,
							(count, resource) => count - give[resource] + receive[resource],
						),
					},
		)

		return { kind: "accepted", game: Game.make({ ...game, seats, revision }) }
	}

	const progress: GameProgress =
		attempt.kind === "roll"
			? {
					...game.progress,
					activity: {
						kind: "roll-pending",
						request: { expected: { ...attempt.expected, revision } },
					},
				}
			: {
					kind: "running",
					remaining: game.progress.remaining,
					turn: {
						seat: (
							{
								A: "B",
								B: "C",
								C: game.seatCount === 4 ? "D" : "A",
								D: "A",
							} satisfies globalThis.Record<SeatId, SeatId>
						)[turn.seat],
						timing: { kind: "before-roll" },
						actionCardUsed: false,
					},
					activity: { kind: "ready", offer: Option.none() },
				}

	const seats =
		attempt.kind === "end-turn"
			? Array.map(game.seats, seat =>
					seat.id === turn.seat
						? {
								...seat,
								development: {
									...seat.development,
									ready: [...seat.development.ready, ...seat.development.new],
									new: [],
								},
							}
						: seat,
				)
			: game.seats

	return { kind: "accepted", game: settleTransition({ ...game, seats, revision, progress }) }
}

/** The card each terrain pays. */
export const terrainResource = {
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

	if (
		game.progress.kind !== "running" ||
		game.progress.activity.kind !== "roll-pending" ||
		!Schema.toEquivalence(RollRequest)(game.progress.activity.request, request)
	)
		return { kind: "rejected", reason: { kind: "wrong-phase" } }

	if (game.revision === Number.MAX_SAFE_INTEGER)
		return { kind: "rejected", reason: { kind: "revision-exhausted" } }

	const turn: TurnFrame = Option.match(dice, {
		onNone: () => game.progress.turn,
		onSome: dice => ({ ...game.progress.turn, timing: { kind: "after-roll", dice } }),
	})

	const activity: Activity = Option.match(dice, {
		onNone: () => ({ kind: "ready", offer: Option.none() }),
		onSome: rolled => {
			if (rolled[0] + rolled[1] !== 7) return { kind: "ready", offer: Option.none() }

			const outstanding = Array.map(
				Array.filter(game.seats, seat => total(seat.hand) > game.rules.cardLimit),
				seat => seat.id,
			)

			return Array.isArrayNonEmpty(outstanding)
				? {
						kind: "discarding",
						window: { opened: GameRevision.make(game.revision + 1), owing: outstanding },
					}
				: { kind: "moving-robber", cause: "seven" }
		},
	})

	const seats = Option.match(dice, {
		onNone: () => game.seats,
		onSome: rolled => (rolled[0] + rolled[1] === 7 ? game.seats : produce(game, rolled)),
	})

	return {
		kind: "accepted",
		game: pastStuckRobber(
			Game.make({
				...game,
				revision: GameRevision.make(game.revision + 1),
				progress: { kind: "running", remaining: game.progress.remaining, turn, activity },
				seats,
			}),
		),
	}
}

type ResolveRollInput = {
	readonly game: Game
	readonly request: RollRequest
	readonly dice: Dice
}

export const resolveRoll = ({ game, request, dice }: ResolveRollInput): TurnResult =>
	completeRoll(game, request, Option.some(dice))

type FailRollInput = {
	readonly game: Game
	readonly request: RollRequest
}

export const failRoll = ({ game, request }: FailRollInput): TurnResult =>
	completeRoll(game, request, Option.none())

export const PlayerTurn = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("none") }),
	Schema.Struct({
		kind: Schema.Literal("unavailable"),
		reason: Schema.Literal("revision-exhausted"),
	}),
	Schema.Struct({ kind: Schema.Literal("free-roads"), roads: Schema.Array(FreeRoadAttempt) }),
	Schema.Struct({
		kind: Schema.Literal("awaiting-roll"),
		roll: RollAttempt,
		plays: Schema.Array(PlayDevelopmentAttempt),
	}),
	Schema.Struct({
		kind: Schema.Literal("actions"),
		proposal: Schema.Option(TurnToken),
		builds: Schema.Array(BuildAttempt),
		rates: BankRates,
		/** Every exchange for one card this seat may make. Their terms may be added up into one attempt. */
		maritime: Schema.Array(MaritimeAttempt).check(Schema.isMaxLength(20)),
		endTurn: EndTurnAttempt,
		buy: Schema.Option(BuyDevelopmentAttempt),
		plays: Schema.Array(PlayDevelopmentAttempt),
	}),
	Schema.Struct({
		kind: Schema.Literal("responding"),
		current: TradeResponse,
		accept: Schema.Option(RespondTradeAttempt),
		rejection: Schema.Option(TurnRejection),
		decline: RespondTradeAttempt,
		counter: Schema.Option(TurnToken),
	}),
	Schema.Struct({
		kind: Schema.Literal("offering"),
		confirmations: Schema.Array(ConfirmTradeAttempt),
		replace: Schema.Option(TurnToken),
		close: CloseTradeAttempt,
	}),
	Schema.Struct({ kind: Schema.Literal("discarding"), expected: TurnToken, required: Schema.Int }),
	Schema.Struct({ kind: Schema.Literal("moving-robber"), moves: Schema.Array(MoveRobberAttempt) }),
	Schema.Struct({
		kind: Schema.Literal("choosing-victim"),
		choices: Schema.Array(ChooseVictimAttempt),
	}),
])

export type PlayerTurn = typeof PlayerTurn.Type

export const PublicSeat = Schema.Struct({
	id: SeatId,
	color: SeatColor,
	handCount: Schema.Int,
	developmentCount: Schema.Int,
	roadLength: Schema.Int,
	buildingPoints: Schema.Int,
	longestRoad: Schema.Boolean,
	largestArmy: Schema.Boolean,
	playedKnights: Schema.Int,
	points: Schema.Int,
	supply: Schema.Struct({
		settlements: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 })),
		roads: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 15 })),
		cities: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 4 })),
	}),
})

export type PublicSeat = typeof PublicSeat.Type

export const OwnSeat = Schema.Struct({
	id: SeatId,
	hand: Hand,
	development: Schema.Struct({ ready: CardCollection, new: CardCollection }),
})

export type OwnSeat = typeof OwnSeat.Type

export const PlayerView = Schema.Struct({
	own: OwnSeat,
	rules: GameRules,
	robber: HexId,
	generation: SetupGeneration,
	revision: GameRevision,
	phase: GameStatus,
	turn: PlayerTurn,
	roads: Snapshot.fields.roads,
	buildings: Snapshot.fields.buildings,
	/** The cards left in the bank, or none where the rules hide them. */
	bank: Schema.Option(Hand),
	/** The development cards nobody has bought, or none where the rules hide them. */
	deck: Schema.Option(Schema.Int),
	piles: BankPiles,
	winner: Schema.Option(Schema.Struct({ seat: SeatId, total: Schema.Int, hidden: Schema.Int })),
	seats: Schema.Array(PublicSeat).check(Schema.isBetweenLength(3, 4)),
})

export type PlayerView = typeof PlayerView.Type

export const DevelopmentCost = {
	brick: 0,
	lumber: 0,
	wool: 1,
	grain: 1,
	ore: 1,
} as const satisfies typeof HandFields.Type

const bankOf = (game: Snapshot) =>
	Record.map(
		{ brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19 },
		(count, resource) =>
			count - Array.reduce(game.seats, 0, (sum, seat) => sum + seat.hand[resource]),
	)

function statusOf(game: Game): GameStatus {
	const { progress } = game
	const { turn } = progress

	if (progress.kind === "finished") return { kind: "terminal", winner: progress.winner }

	if (progress.kind !== "running") return { kind: "awaiting-roll", seat: turn.seat }

	return Match.value(progress.activity).pipe(
		Match.discriminatorsExhaustive("kind")({
			ready: activity =>
				turn.timing.kind === "before-roll"
					? ({ kind: "awaiting-roll", seat: turn.seat } satisfies GameStatus)
					: ({
							kind: "actions",
							seat: turn.seat,
							dice: turn.timing.dice,
							offer: activity.offer,
						} satisfies GameStatus),
			"roll-pending": () => ({ kind: "awaiting-roll", seat: turn.seat }) satisfies GameStatus,
			"free-roads": () => ({ kind: "free-roads", seat: turn.seat }) satisfies GameStatus,
			discarding: activity => {
				// Game validation requires discarding to follow a seven roll; other timing is an engine defect.
				if (turn.timing.kind !== "after-roll") throw new Error("Invalid discard timing")

				return {
					kind: "discarding",
					seat: turn.seat,
					dice: turn.timing.dice,
					owing: activity.window.owing,
				} satisfies GameStatus
			},
			"moving-robber": activity =>
				({
					kind: "moving-robber",
					seat: turn.seat,
					timing: turn.timing,
					cause: activity.cause,
				}) satisfies GameStatus,
			"choosing-victim": activity => victimStatus(turn, activity.cause),
			"theft-pending": activity => victimStatus(turn, activity.cause),
			"theft-failed": activity => victimStatus(turn, activity.cause),
		}),
	)
}

const victimStatus = (turn: TurnFrame, cause: "seven" | "knight") =>
	({ kind: "choosing-victim", seat: turn.seat, timing: turn.timing, cause }) satisfies GameStatus

function developmentPlays(game: Game): readonly PlayDevelopmentAttempt[] {
	const expected = tokenFor(game)

	const candidates: PlayDevelopmentAttempt[] = [
		{ kind: "play-knight", expected },
		{ kind: "play-road-building", expected },
		...Array.map(
			Resource.literals,
			resource => ({ kind: "play-monopoly", expected, resource }) satisfies PlayDevelopmentAttempt,
		),
	]

	const bank = bankOf(game)
	const { bankHidden } = game.rules
	const quantity = Math.min(2, total(bank))

	/**
	 * A hidden bank offers any cards whose piles are not empty, as every seat can see. Two of a kind
	 * may be more than the pile holds, which only playing the card tells.
	 */
	const mayBeShort = (attempt: PlayDevelopmentAttempt) =>
		bankHidden &&
		attempt.kind === "play-year-of-plenty" &&
		Array.every(Resource.literals, resource => attempt.cards[resource] === 0 || bank[resource] > 0)

	if (quantity > 0) {
		for (const first of Resource.literals) {
			if (quantity === 1)
				candidates.push({
					kind: "play-year-of-plenty",
					expected,
					cards: { brick: 0, lumber: 0, ore: 0, wool: 0, grain: 0, [first]: 1 },
				})
			else
				for (const second of Resource.literals) {
					const cards = { brick: 0, lumber: 0, ore: 0, wool: 0, grain: 0 }
					cards[first]++
					cards[second]++

					if (
						!Array.some(
							candidates,
							candidate =>
								candidate.kind === "play-year-of-plenty" &&
								Schema.toEquivalence(CardVector)(candidate.cards, cards),
						)
					)
						candidates.push({ kind: "play-year-of-plenty", expected, cards })
				}
		}
	}

	return Array.filter(candidates, attempt => {
		const result = developmentAttempt(game, attempt)

		return (
			result.kind === "accepted" || (result.reason.kind === "bank-shortage" && mayBeShort(attempt))
		)
	})
}

function readyTurn(
	game: Game,
	viewer: SeatId,
	turn: TurnFrame,
	offer: Option.Option<TradeOffer>,
): PlayerTurn {
	const expected: TurnToken = { generation: game.generation, revision: game.revision, seat: viewer }

	if (turn.timing.kind === "before-roll") {
		if (viewer !== turn.seat) return { kind: "none" }

		if (!capacity(game, incrementsFor(game, "roll")))
			return { kind: "unavailable", reason: "revision-exhausted" }

		return {
			kind: "awaiting-roll",
			roll: { kind: "roll", expected },
			plays: developmentPlays(game),
		}
	}

	if (Option.isSome(offer)) {
		const openOffer = offer.value

		const offerToken: TurnToken = {
			generation: game.generation,
			revision: openOffer.openedRevision,
			seat: viewer,
		}

		if (viewer === openOffer.from) {
			if (!capacity(game, 2)) return { kind: "unavailable", reason: "revision-exhausted" }
			const close: CloseTradeAttempt = { kind: "close-trade", expected: offerToken }

			const confirmations = Array.flatMap(openOffer.responses, entry => {
				const terms =
					entry.response.kind === "accepted"
						? Option.some(openOffer.terms)
						: entry.response.kind === "countered"
							? Option.some(entry.response.terms)
							: Option.none()

				return terms.pipe(
					Option.flatMap(terms => {
						const confirm: ConfirmTradeAttempt = {
							kind: "confirm-trade",
							expected: offerToken,
							partner: entry.seat,
							terms,
						}

						return trade(game, confirm).kind === "accepted" ? Option.some(confirm) : Option.none()
					}),
					Option.toArray,
				)
			})

			return {
				kind: "offering",
				confirmations,
				replace: capacity(game, 3) ? Option.some(offerToken) : Option.none(),
				close,
			}
		}

		// Game validation guarantees every non-offeror seat appears in `responses`.
		const entry = Option.getOrThrow(
			Array.findFirst(openOffer.responses, response => response.seat === viewer),
		)

		const decline: RespondTradeAttempt = {
			kind: "respond-trade",
			expected: offerToken,
			response: { kind: "declined" },
		}

		if (trade(game, decline).kind !== "accepted")
			return { kind: "unavailable", reason: "revision-exhausted" }

		const accept: RespondTradeAttempt = {
			kind: "respond-trade",
			expected: offerToken,
			response: { kind: "accepted" },
		}

		const result = trade(game, accept)

		return {
			kind: "responding",
			current: entry.response,
			accept: result.kind === "accepted" ? Option.some(accept) : Option.none(),
			rejection: result.kind === "rejected" ? Option.some(result.reason) : Option.none(),
			decline,
			counter: capacity(game, 3) ? Option.some(offerToken) : Option.none(),
		}
	}

	if (viewer !== turn.seat) return { kind: "none" }

	if (game.revision === Number.MAX_SAFE_INTEGER)
		return { kind: "unavailable", reason: "revision-exhausted" }

	const targets: readonly BuildTarget[] = [
		...Array.map(game.board.edges, edge => ({ kind: "road", edge: edge.id }) satisfies BuildTarget),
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
		Array.filter(
			target =>
				capacity(game, incrementsFor(game, "build")) &&
				Option.isNone(rejectBuild(game, viewer, target)),
		),
		Array.map(target => ({ kind: "build", expected, target }) satisfies BuildAttempt),
	)

	const rates = bestRates({ pieces: game, seat: viewer })

	const buy = { kind: "buy-development", expected } satisfies typeof BuyDevelopmentAttempt.Type

	return {
		kind: "actions",
		proposal: capacity(game, 3) ? Option.some(expected) : Option.none(),
		builds,
		rates,
		maritime: Array.filter(
			Array.flatMap(Resource.literals, give =>
				Array.map(
					Resource.literals,
					receive =>
						({
							kind: "maritime",
							expected,
							terms: {
								give: { ...noCards, [give]: rates[give] },
								receive: { ...noCards, [receive]: 1 },
							},
						}) satisfies MaritimeAttempt,
				),
			),
			attempt => capacity(game, 2) && Option.isNone(rejectMaritime(game, attempt)),
		),
		endTurn: { kind: "end-turn", expected },
		buy: developmentAttempt(game, buy).kind === "accepted" ? Option.some(buy) : Option.none(),
		plays: developmentPlays(game),
	}
}

function turnFor(game: Game, viewer: SeatId): PlayerTurn {
	if (game.progress.kind !== "running") return { kind: "none" }
	const { turn, activity } = game.progress
	const active = viewer === turn.seat
	const expected: TurnToken = { generation: game.generation, revision: game.revision, seat: viewer }

	return Match.value(activity).pipe(
		Match.discriminatorsExhaustive("kind")({
			ready: activity => readyTurn(game, viewer, turn, activity.offer),
			"roll-pending": (): PlayerTurn => ({ kind: "none" }),
			"theft-pending": (): PlayerTurn => ({ kind: "none" }),
			"theft-failed": (): PlayerTurn => ({ kind: "none" }),
			"free-roads": (): PlayerTurn =>
				active ? { kind: "free-roads", roads: freeRoads(game) } : { kind: "none" },
			discarding: ({ window }): PlayerTurn =>
				window.owing.includes(viewer)
					? {
							kind: "discarding",
							expected: { generation: game.generation, revision: window.opened, seat: viewer },
							required: Math.floor(total(player(game, viewer).hand) / 2),
						}
					: { kind: "none" },
			"moving-robber": (): PlayerTurn =>
				active
					? {
							kind: "moving-robber",
							moves: Array.map(robberHexes(game, viewer), hex => ({
								kind: "move-robber",
								expected,
								target: { kind: "hex", hex: hex.id },
							})),
						}
					: { kind: "none" },
			"choosing-victim": (): PlayerTurn =>
				active
					? {
							kind: "choosing-victim",
							choices: Array.map(victims(game, viewer), seat => ({
								kind: "choose-victim",
								expected,
								victim: seat.id,
							})),
						}
					: { kind: "none" },
		}),
	)
}

/**
 * A seat the game waits on. During a discard window every owing seat may act;
 * this returns the first in roster order. During an open offer every other
 * seat may respond and the offeror may confirm or close; this returns the
 * first pending respondent in roster order, or the offeror when none is pending.
 */
export const actingSeat = ({ game: { progress } }: GameInput): SeatId => {
	if (progress.kind !== "running") return progress.turn.seat
	const { activity } = progress

	if (activity.kind === "ready" && Option.isSome(activity.offer)) {
		const pending = Array.findFirst(
			activity.offer.value.responses,
			entry => entry.response.kind === "pending",
		)

		return Option.isSome(pending) ? pending.value.seat : activity.offer.value.from
	}

	// The window schema requires at least one owing seat.
	return activity.kind === "discarding"
		? Option.getOrThrow(Array.head(activity.window.owing))
		: progress.turn.seat
}

type ProjectForInput = {
	readonly game: Game
	readonly viewer: SeatId
}

export const projectFor = ({ game, viewer }: ProjectForInput): PlayerView => {
	const own = Array.findFirst(game.seats, seat => seat.id === viewer)

	// Callers authorize the viewer against the seated roster before projecting.
	if (Option.isNone(own)) throw new Error(`Seat ${viewer} is not seated`)

	return PlayerView.make({
		own: {
			id: viewer,
			hand: own.value.hand,
			development: { ready: own.value.development.ready, new: own.value.development.new },
		},
		rules: game.rules,
		robber: game.robber,
		generation: game.generation,
		revision: game.revision,
		phase: statusOf(game),
		turn: turnFor(game, viewer),
		...bankInView({
			rules: game.rules,
			cards: bankOf(game),
			deck:
				game.progress.kind === "running" || game.progress.kind === "finished"
					? game.progress.remaining.length
					: 0,
		}),
		winner:
			game.progress.kind === "finished"
				? Option.some({
						seat: game.progress.winner,
						total: points(game, game.progress.winner) + hiddenPoints(game, game.progress.winner),
						hidden: hiddenPoints(game, game.progress.winner),
					})
				: Option.none(),
		roads: game.roads,
		buildings: game.buildings,
		seats: Array.map(game.seats, seat => ({
			id: seat.id,
			handCount: total(seat.hand),
			developmentCount: seat.development.ready.length + seat.development.new.length,
			roadLength: roadLength({ pieces: game, seat: seat.id }),
			buildingPoints: buildingPoints(game, seat.id),
			longestRoad: Option.contains(game.awards.longestRoad, seat.id),
			largestArmy: Option.contains(game.awards.largestArmy, seat.id),
			playedKnights: Array.filter(seat.development.played, card => card === "knight").length,
			points: points(game, seat.id),
			// Game validation restricts seat IDs to the fixed roster.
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

export const DrawView = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("deck-pending"), request: DeckRequest }),
	Schema.Struct({ kind: Schema.Literal("deck-failed"), retry: Schema.Option(RetryDeckAttempt) }),
	Schema.Struct({ kind: Schema.Literal("roll-pending"), request: RollRequest }),
	Schema.Struct({ kind: Schema.Literal("theft-pending"), request: TheftRequest }),
	Schema.Struct({
		kind: Schema.Literal("theft-failed"),
		victim: SeatId,
		recovery: Schema.Union([
			Schema.Struct({ kind: Schema.Literal("retry"), attempt: RetryTheftAttempt }),
			Schema.Struct({ kind: Schema.Literal("restart-required") }),
		]),
	}),
])

export type DrawView = typeof DrawView.Type

/**
 * Returns the pending or failed draw for the room, which owns randomness.
 * Its requests carry server-only state, so the room must never send a
 * `DrawView`; it resolves draws itself and sends `projectFor` views instead.
 */
export const projectDraw = ({ game }: GameInput): Option.Option<DrawView> => {
	const { progress } = game

	if (progress.kind === "deck-pending")
		return Option.some({ kind: "deck-pending", request: progress.request })

	if (progress.kind === "deck-failed")
		return Option.some({
			kind: "deck-failed",
			retry: capacity(game, 2)
				? Option.some({ kind: "retry-deck", expected: tokenFor(game) })
				: Option.none(),
		})

	if (progress.kind === "finished") return Option.none()
	const { activity } = progress

	if (activity.kind === "roll-pending")
		return Option.some({ kind: "roll-pending", request: activity.request })

	if (activity.kind === "theft-pending")
		return Option.some({ kind: "theft-pending", request: activity.request })

	if (activity.kind === "theft-failed")
		return Option.some({
			kind: "theft-failed",
			victim: activity.victim,
			recovery: capacity(game, incrementsFor(game, "retry-theft"))
				? { kind: "retry", attempt: { kind: "retry-theft", expected: tokenFor(game) } }
				: { kind: "restart-required" },
		})

	return Option.none()
}

function tokenFor(game: Game): TurnToken {
	return { generation: game.generation, revision: game.revision, seat: game.progress.turn.seat }
}

type RunningProgress = Extract<GameProgress, { readonly kind: "running" }>

/**
 * One owing seat's discard. Tokens carry the window's opening revision rather
 * than the current one, so discards land in any order. A seat that already
 * discarded, or never owed, is no longer in `owing` and is refused.
 */
function discard(
	game: Game,
	progress: RunningProgress,
	window: DiscardWindow,
	attempt: DiscardAttempt,
): TurnResult {
	const reject = (kind: TurnRejection["kind"]): TurnResult => ({
		kind: "rejected",
		reason: { kind },
	})

	const { expected } = attempt

	if (expected.generation !== game.generation || expected.revision !== window.opened)
		return reject("stale-token")

	if (!window.owing.includes(expected.seat)) return reject("wrong-seat")

	if (!capacity(game, incrementsFor(game, "discard"))) return reject("revision-exhausted")
	const decoded = Schema.decodeResult(CardVector)(attempt.cards)
	const hand = player(game, expected.seat).hand

	if (
		Result.isFailure(decoded) ||
		total(decoded.success) !== Math.floor(total(hand) / 2) ||
		!holds(hand, decoded.success)
	)
		return reject("invalid-discard")
	const cards = decoded.success
	const nextHand = { ...hand }

	for (const resource of Resource.literals) nextHand[resource] -= cards[resource]
	const owing = Array.filter(window.owing, seat => seat !== expected.seat)

	const activity: Activity = Array.isReadonlyArrayNonEmpty(owing)
		? { kind: "discarding", window: { opened: window.opened, owing } }
		: { kind: "moving-robber", cause: "seven" }

	return {
		kind: "accepted",
		game: pastStuckRobber(
			Game.make({
				...game,
				revision: GameRevision.make(game.revision + 1),
				progress: { ...progress, activity },
				seats: Array.map(game.seats, seat =>
					seat.id === expected.seat ? { ...seat, hand: nextHand } : seat,
				),
			}),
		),
	}
}

type RobberCauseContext = {
	readonly cause: "seven" | "knight"
}

function sevenAttempt(
	game: Game,
	attempt: MoveRobberAttempt | ChooseVictimAttempt | RetryTheftAttempt,
	revision: GameRevision,
): TurnResult {
	const phase = game.progress.kind === "running" ? game.progress.activity : game.progress
	const { turn } = game.progress

	const reject = (kind: TurnRejection["kind"]): TurnResult => ({
		kind: "rejected",
		reason: { kind },
	})

	if (game.progress.kind !== "running") return reject("wrong-phase")

	const context = {
		cause: "cause" in phase ? phase.cause : "seven",
	} satisfies RobberCauseContext

	const actions = { kind: "ready", offer: Option.none() } satisfies Activity

	const theftFrom = (victim: SeatId): Activity => ({
		kind: "theft-pending",
		...context,
		request: {
			expected: { ...attempt.expected, revision },
			victim,
			cardCount: CardCount.make(total(player(game, victim).hand)),
		},
	})

	if (attempt.kind === "move-robber") {
		if (!Array.some(robberHexes(game, turn.seat), hex => hex.id === attempt.target.hex))
			return reject("invalid-hex")
		const moved = { ...game, robber: attempt.target.hex }
		const choices = victims(moved, turn.seat)

		return {
			kind: "accepted",
			game: Game.make({
				...moved,
				revision,
				progress: {
					kind: "running",
					remaining: game.progress.remaining,
					turn,
					// One victim is no choice, so the theft follows at once.
					activity:
						choices.length > 1
							? { kind: "choosing-victim", ...context }
							: Option.match(Array.head(choices), {
									onNone: () => actions,
									onSome: ({ id }) => theftFrom(id),
								}),
				},
			}),
		}
	}

	if (attempt.kind === "choose-victim" || attempt.kind === "retry-theft") {
		const victim =
			attempt.kind === "choose-victim"
				? attempt.victim
				: phase.kind === "theft-failed"
					? phase.victim
					: turn.seat

		if (!Array.some(victims(game, turn.seat), seat => seat.id === victim))
			return reject("invalid-victim")

		return {
			kind: "accepted",
			game: Game.make({
				...game,
				revision,
				progress: {
					kind: "running",
					remaining: game.progress.remaining,
					turn,
					activity: theftFrom(victim),
				},
			}),
		}
	}

	return reject("wrong-phase")
}

const theftEqual = Schema.toEquivalence(TheftRequest)

function completeTheft(
	game: Game,
	request: TheftRequest,
	cardIndex: Option.Option<TheftIndex>,
): TurnResult {
	if (
		game.progress.kind !== "running" ||
		game.progress.activity.kind !== "theft-pending" ||
		!theftEqual(game.progress.activity.request, request)
	)
		return { kind: "rejected", reason: { kind: "invalid-request" } }

	const { turn } = game.progress

	if (
		Option.isSome(cardIndex) &&
		(!Schema.is(TheftIndex)(cardIndex.value) || cardIndex.value >= request.cardCount)
	)
		return { kind: "rejected", reason: { kind: "invalid-index" } }

	if (!capacity(game, 1)) return { kind: "rejected", reason: { kind: "revision-exhausted" } }
	let seats = game.seats

	if (Option.isSome(cardIndex)) {
		let index: number = cardIndex.value
		const hand = player(game, request.victim).hand

		// Game validation fixes cardCount to the victim hand total, and the index was checked above.
		const resource = Option.getOrThrow(
			Array.findFirst(Resource.literals, resource => {
				if (index < hand[resource]) return true
				index -= hand[resource]

				return false
			}),
		)

		seats = Array.map(seats, seat =>
			seat.id === request.victim
				? { ...seat, hand: { ...seat.hand, [resource]: seat.hand[resource] - 1 } }
				: seat.id === turn.seat
					? { ...seat, hand: { ...seat.hand, [resource]: seat.hand[resource] + 1 } }
					: seat,
		)
	}

	return {
		kind: "accepted",
		game: Game.make({
			...game,
			seats,
			revision: GameRevision.make(game.revision + 1),
			progress: {
				kind: "running",
				remaining: game.progress.remaining,
				turn,
				activity: Option.isSome(cardIndex)
					? { kind: "ready", offer: Option.none() }
					: { kind: "theft-failed", cause: game.progress.activity.cause, victim: request.victim },
			},
		}),
	}
}

type ResolveTheftInput = {
	readonly game: Game
	readonly request: TheftRequest
	readonly cardIndex: TheftIndex
}

export const resolveTheft = ({ game, request, cardIndex }: ResolveTheftInput): TurnResult =>
	completeTheft(game, request, Option.some(cardIndex))

type FailTheftInput = {
	readonly game: Game
	readonly request: TheftRequest
}

export const failTheft = ({ game, request }: FailTheftInput): TurnResult =>
	completeTheft(game, request, Option.none())

const validTerms = (terms: TradeTerms) =>
	total(terms.give) > 0 &&
	total(terms.receive) > 0 &&
	Array.every(
		Resource.literals,
		resource => terms.give[resource] === 0 || terms.receive[resource] === 0,
	)

const holds = (hand: CardVector, cards: CardVector) =>
	Array.every(Resource.literals, resource => hand[resource] >= cards[resource])

const termsEqual = Schema.toEquivalence(TradeTerms)

function trade(
	game: Game,
	attempt: ProposeTradeAttempt | RespondTradeAttempt | ConfirmTradeAttempt | CloseTradeAttempt,
): TurnResult {
	const reject = (kind: TurnRejection["kind"]): TurnResult => ({
		kind: "rejected",
		reason: { kind },
	})

	const { expected } = attempt

	if (expected.generation !== game.generation) return reject("stale-token")

	if (game.progress.kind !== "running") return reject("wrong-phase")
	const { turn, activity } = game.progress

	if (activity.kind !== "ready" || turn.timing.kind !== "after-roll") {
		if (expected.revision !== game.revision) return reject("stale-token")

		return reject("wrong-phase")
	}

	const requiredRevision = Option.isSome(activity.offer)
		? activity.offer.value.openedRevision
		: game.revision

	if (expected.revision !== requiredRevision) return reject("stale-token")

	if (!Array.some(game.seats, seat => seat.id === expected.seat)) return reject("wrong-seat")

	if (attempt.kind === "propose-trade") {
		if (expected.seat !== turn.seat) return reject("wrong-seat")

		if (!capacity(game, 3)) return reject("revision-exhausted")

		if (!Schema.is(TradeTerms)(attempt.terms) || !validTerms(attempt.terms))
			return reject("invalid-trade")

		if (!holds(player(game, turn.seat).hand, attempt.terms.give)) return reject("unaffordable")
		const revision = GameRevision.make(game.revision + 1)

		const offer: TradeOffer = {
			from: turn.seat,
			terms: attempt.terms,
			openedRevision: revision,
			responses: Array.map(
				Array.filter(game.seats, seat => seat.id !== turn.seat),
				seat => ({ seat: seat.id, response: { kind: "pending" as const } }),
			),
		}

		return {
			kind: "accepted",
			game: Game.make({
				...game,
				revision,
				progress: { ...game.progress, activity: { kind: "ready", offer: Option.some(offer) } },
			}),
		}
	}

	if (Option.isNone(activity.offer)) return reject("no-active-negotiation")
	const offer = activity.offer.value

	if (attempt.kind === "respond-trade") {
		if (expected.seat === offer.from) return reject("wrong-seat")

		if (!Schema.is(TradeAnswer)(attempt.response)) return reject("invalid-trade")

		const closing =
			attempt.response.kind === "declined" &&
			Array.every(
				offer.responses,
				entry => entry.seat === expected.seat || entry.response.kind === "declined",
			)

		if (!capacity(game, closing ? 2 : 3)) return reject("revision-exhausted")

		if (attempt.response.kind === "accepted") {
			if (!holds(player(game, expected.seat).hand, offer.terms.receive))
				return reject("unaffordable")
		} else if (attempt.response.kind === "countered") {
			if (!validTerms(attempt.response.terms)) return reject("invalid-trade")

			if (!holds(player(game, expected.seat).hand, attempt.response.terms.receive))
				return reject("unaffordable")
		}

		const responses = Array.map(offer.responses, entry =>
			entry.seat === expected.seat ? { seat: entry.seat, response: attempt.response } : entry,
		)

		return {
			kind: "accepted",
			game: Game.make({
				...game,
				revision: GameRevision.make(game.revision + 1),
				progress: {
					...game.progress,
					activity: {
						kind: "ready",
						offer: closing ? Option.none() : Option.some({ ...offer, responses }),
					},
				},
			}),
		}
	}

	if (expected.seat !== offer.from) return reject("wrong-seat")

	if (!capacity(game, 2)) return reject("revision-exhausted")

	if (attempt.kind === "close-trade")
		return {
			kind: "accepted",
			game: Game.make({
				...game,
				revision: GameRevision.make(game.revision + 1),
				progress: { ...game.progress, activity: { kind: "ready", offer: Option.none() } },
			}),
		}

	const partnerEntry = Array.findFirst(offer.responses, entry => entry.seat === attempt.partner)

	if (Option.isNone(partnerEntry)) return reject("invalid-participant")

	if (!Schema.is(TradeTerms)(attempt.terms) || !validTerms(attempt.terms))
		return reject("invalid-trade")

	const partnerResponse = partnerEntry.value.response

	const agreedTerms =
		partnerResponse.kind === "accepted"
			? Option.some(offer.terms)
			: partnerResponse.kind === "countered"
				? Option.some(partnerResponse.terms)
				: Option.none()

	if (Option.isNone(agreedTerms) || !termsEqual(attempt.terms, agreedTerms.value))
		return reject("stale-token")

	if (
		!holds(player(game, offer.from).hand, attempt.terms.give) ||
		!holds(player(game, attempt.partner).hand, attempt.terms.receive)
	)
		return reject("unaffordable")

	const seats = Array.map(game.seats, seat => {
		if (seat.id !== offer.from && seat.id !== attempt.partner) return seat
		const hand = { ...seat.hand }

		for (const resource of Resource.literals)
			hand[resource] +=
				(seat.id === offer.from ? -1 : 1) *
				(attempt.terms.give[resource] - attempt.terms.receive[resource])

		return { ...seat, hand }
	})

	return {
		kind: "accepted",
		game: Game.make({
			...game,
			seats,
			revision: GameRevision.make(game.revision + 1),
			progress: { ...game.progress, activity: { kind: "ready", offer: Option.none() } },
		}),
	}
}

const deckEqual = Schema.toEquivalence(DeckRequest)

function completeDevelopmentDeck(
	game: Game,
	request: DeckRequest,
	deck: Option.Option<readonly DevelopmentCard[]>,
): TurnResult {
	if (game.progress.kind !== "deck-pending" || !deckEqual(game.progress.request, request))
		return { kind: "rejected", reason: { kind: "invalid-request" } }

	if (Option.isSome(deck) && !Schema.is(DevelopmentDeck)(deck.value))
		return { kind: "rejected", reason: { kind: "invalid-development" } }

	if (!capacity(game, 1)) return { kind: "rejected", reason: { kind: "revision-exhausted" } }
	const turn = game.progress.turn

	const progress: GameProgress = Option.isSome(deck)
		? {
				kind: "running",
				turn,
				remaining: deck.value,
				activity: { kind: "ready", offer: Option.none() },
			}
		: { kind: "deck-failed", turn }

	return {
		kind: "accepted",
		game: Game.make({ ...game, revision: GameRevision.make(game.revision + 1), progress }),
	}
}

type ResolveDevelopmentDeckInput = {
	readonly game: Game
	readonly request: DeckRequest
	readonly deck: readonly DevelopmentCard[]
}

export const resolveDevelopmentDeck = ({
	game,
	request,
	deck,
}: ResolveDevelopmentDeckInput): TurnResult =>
	completeDevelopmentDeck(game, request, Option.some(deck))

type FailDevelopmentDeckInput = {
	readonly game: Game
	readonly request: DeckRequest
}

export const failDevelopmentDeck = ({ game, request }: FailDevelopmentDeckInput): TurnResult =>
	completeDevelopmentDeck(game, request, Option.none())

function freeRoads(game: Game): readonly FreeRoadAttempt[] {
	return Array.map(
		Array.filter(game.board.edges, edge =>
			Option.isNone(
				rejectBuild(game, game.progress.turn.seat, { kind: "road", edge: edge.id }, true),
			),
		),
		edge => ({ kind: "free-road", expected: tokenFor(game), edge: edge.id }),
	)
}

function developmentAttempt(
	game: Game,
	attempt: typeof BuyDevelopmentAttempt.Type | PlayDevelopmentAttempt | FreeRoadAttempt,
): TurnResult {
	const reject = (kind: TurnRejection["kind"]): TurnResult => ({
		kind: "rejected",
		reason: { kind },
	})

	const token = rejectToken(game, attempt.expected)

	if (Result.isFailure(token)) return { kind: "rejected", reason: token.failure }

	if (game.progress.kind !== "running") return reject("wrong-phase")
	const { turn, activity } = game.progress
	const revision = () => GameRevision.make(game.revision + 1)

	if (attempt.kind === "free-road") {
		if (activity.kind !== "free-roads") return reject("wrong-phase")

		if (!capacity(game, activity.remaining + continuation(game)))
			return reject("revision-exhausted")
		const invalid = rejectBuild(game, turn.seat, { kind: "road", edge: attempt.edge }, true)

		if (Option.isSome(invalid)) return { kind: "rejected", reason: invalid.value }
		const roads = [...game.roads, { edge: attempt.edge, seat: turn.seat }]
		const next = { ...game, roads }

		const more =
			activity.remaining === 2 &&
			Array.some(game.board.edges, edge =>
				Option.isNone(rejectBuild(next, turn.seat, { kind: "road", edge: edge.id }, true)),
			)

		return {
			kind: "accepted",
			game: settleTransition({
				...next,
				revision: revision(),
				progress: {
					...game.progress,
					activity: more
						? { kind: "free-roads", remaining: 1 }
						: { kind: "ready", offer: Option.none() },
				},
			}),
		}
	}

	if (activity.kind !== "ready" || Option.isSome(activity.offer)) return reject("wrong-phase")
	const own = player(game, turn.seat)

	if (attempt.kind === "buy-development") {
		if (turn.timing.kind !== "after-roll") return reject("wrong-phase")

		if (!capacity(game, 2)) return reject("revision-exhausted")
		const card = Array.head(game.progress.remaining)

		if (Option.isNone(card)) return reject("deck-empty")

		if (own.hand.ore < 1 || own.hand.wool < 1 || own.hand.grain < 1) return reject("unaffordable")

		const seats = Array.map(game.seats, seat =>
			seat.id === turn.seat
				? {
						...seat,
						hand: {
							...seat.hand,
							ore: seat.hand.ore - 1,
							wool: seat.hand.wool - 1,
							grain: seat.hand.grain - 1,
						},
						development: { ...seat.development, new: [...seat.development.new, card.value] },
					}
				: seat,
		)

		return {
			kind: "accepted",
			game: settleTransition({
				...game,
				seats,
				revision: revision(),
				progress: { ...game.progress, remaining: game.progress.remaining.slice(1) },
			}),
		}
	}

	const kind = (
		{
			"play-knight": "knight",
			"play-road-building": "road-building",
			"play-year-of-plenty": "year-of-plenty",
			"play-monopoly": "monopoly",
		} satisfies globalThis.Record<PlayDevelopmentAttempt["kind"], typeof ActionCard.Type>
	)[attempt.kind]

	if (turn.actionCardUsed || !own.development.ready.includes(kind))
		return reject("invalid-development")
	const required = (kind === "knight" ? 4 : kind === "road-building" ? 3 : 1) + continuation(game)

	if (!capacity(game, required)) return reject("revision-exhausted")
	let seats = game.seats
	let nextActivity: Activity = { kind: "ready", offer: Option.none() }

	if (attempt.kind === "play-knight") nextActivity = { kind: "moving-robber", cause: "knight" }

	if (attempt.kind === "play-road-building") {
		if (freeRoads(game).length === 0) return reject("invalid-development")
		nextActivity = { kind: "free-roads", remaining: 2 }
	}

	if (attempt.kind === "play-year-of-plenty") {
		if (Result.isFailure(Schema.decodeResult(CardVector)(attempt.cards)))
			return reject("invalid-development")

		const bank = Record.map(
			{ brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19 },
			(count, resource) =>
				count - Array.reduce(game.seats, 0, (sum, seat) => sum + seat.hand[resource]),
		)

		const available = Array.reduce(Resource.literals, 0, (sum, resource) => sum + bank[resource])

		if (
			available === 0 ||
			total(attempt.cards) !== Math.min(2, available) ||
			Array.some(Resource.literals, resource => attempt.cards[resource] > bank[resource])
		)
			return reject("bank-shortage")
		seats = Array.map(seats, seat => {
			if (seat.id !== turn.seat) return seat
			const hand = { ...seat.hand }

			for (const resource of Resource.literals) hand[resource] += attempt.cards[resource]

			return { ...seat, hand }
		})
	}

	if (attempt.kind === "play-monopoly") {
		if (!Schema.is(Resource)(attempt.resource)) return reject("invalid-development")

		const quantity = Array.reduce(
			Array.filter(seats, seat => seat.id !== turn.seat),
			0,
			(sum, seat) => sum + seat.hand[attempt.resource],
		)

		seats = Array.map(seats, seat => ({
			...seat,
			hand: {
				...seat.hand,
				[attempt.resource]: seat.id === turn.seat ? seat.hand[attempt.resource] + quantity : 0,
			},
		}))
	}

	const index = own.development.ready.indexOf(kind)
	seats = Array.map(seats, seat =>
		seat.id === turn.seat
			? {
					...seat,
					development: {
						...seat.development,
						ready: Array.filter(own.development.ready, (_, i) => i !== index),
						played: [...seat.development.played, kind],
					},
				}
			: seat,
	)

	return {
		kind: "accepted",
		game: pastStuckRobber(
			settleTransition({
				...game,
				seats,
				revision: revision(),
				progress: {
					...game.progress,
					turn: { ...turn, actionCardUsed: true },
					activity: nextActivity,
				},
			}),
		),
	}
}
