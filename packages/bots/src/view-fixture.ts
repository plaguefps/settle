import type { Hand } from "./hand"
/* oxlint-disable effecttsgo/missing-pipeable-signature -- test helpers, read in the order a test calls them. */
import type { BotAttempt, BotView, PlayingBotView, SetupBotView } from "./view"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	type DevelopmentCard,
	type Game,
	type PlayerTurn,
	type PlayerView,
	projectFor,
	projectPlacement,
	projectSetup,
	resolveDevelopmentDeck,
	resolveRoll,
	type SeatId,
	type Setup,
	standardDeck,
	startGame,
	type TurnAttempt,
	type TurnResult,
} from "@settle/game-engine"
import {
	type Board,
	createBaseBoard,
	type EdgeId,
	Resource,
	type VertexId,
} from "@settle/game-model"
import { Array, Effect, Option, pipe, Result } from "effect"
import { pips } from "./board"
import { decide } from "./decide"

/** Fixtures from real engine projections; each test narrows one to the decision under test. */
export const board: Board = await Effect.runPromise(createBaseBoard({ seed: 31 }))

type PlacingInput = {
	readonly setup: Setup
	readonly viewer: SeatId
}

export const placing = ({ setup, viewer }: PlacingInput): SetupBotView => ({
	kind: "setup",
	viewer,
	board: setup.board,
	view: projectPlacement({ setup, viewer }),
})

type PlayingInput = {
	readonly game: Game
	readonly viewer: SeatId
}

export const playing = ({ game, viewer }: PlayingInput): PlayingBotView => ({
	kind: "playing",
	viewer,
	board: game.board,
	view: projectFor({ game, viewer }),
})

export const freshSetup = () => createSetup({ board, seatCount: 3, generation: 0 })

export const accepted = (result: TurnResult): Game => {
	// A rejected fixture step must fail the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

/** A three-seat game after first-legal placement with its deck shuffled: seat A to roll. */
export const awaitingRoll = (): Game => {
	let setup = freshSetup()

	for (;;) {
		const { progress } = projectSetup(setup)

		if (progress.kind === "complete") break

		const placement =
			progress.kind === "settlement"
				? {
						kind: "settlement" as const,
						vertex: Option.getOrThrow(Array.head(progress.legalVertices)),
					}
				: { kind: "road" as const, edge: Option.getOrThrow(Array.head(progress.legalEdges)) }

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture step must fail the test.
		if (result.kind === "rejected") throw new Error(result.reason.kind)
		setup = result.setup
	}

	const game = Result.getOrThrow(startGame({ setup }))

	// A started game always waits on its deck.
	if (game.progress.kind !== "deck-pending") throw new Error("Expected a pending deck")

	return accepted(
		resolveDevelopmentDeck({ game, request: game.progress.request, deck: standardDeck() }),
	)
}

/** Seat A after rolling `dice` (not a seven): its actions are projected. */
export const afterRoll = (
	dice: readonly [1 | 2 | 3 | 4 | 5 | 6, 1 | 2 | 3 | 4 | 5 | 6] = [1, 2],
) => {
	const game = awaitingRoll()
	const { turn } = projectFor({ game, viewer: "A" })

	// The fixture game always hands seat A the roll.
	if (turn.kind !== "awaiting-roll") throw new Error("Expected seat A to roll")
	const rolled = accepted(attemptTurn({ game, attempt: turn.roll }))

	// A roll attempt always leaves a roll pending.
	if (rolled.progress.kind !== "running" || rolled.progress.activity.kind !== "roll-pending")
		throw new Error("Expected a pending roll")

	return accepted(resolveRoll({ game: rolled, request: rolled.progress.activity.request, dice }))
}

export const run = (view: BotView): Option.Option<BotAttempt> => Effect.runSync(decide(view))

export const attempt = (view: BotView): BotAttempt => Option.getOrThrow(run(view))

/** The turn attempt a playing view yields. */
export const act = (view: BotView): TurnAttempt => {
	const chosen = attempt(view)

	// Playing views only ever yield turn attempts.
	if ("placement" in chosen) throw new Error("Expected a turn attempt")

	return chosen
}

export type Actions = Extract<PlayerTurn, { kind: "actions" }>

export const empty = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

export const hexPips = (vertex: VertexId) =>
	pipe(
		board.hexes,
		Array.filter(hex => hex.vertices.includes(vertex)),
		Array.reduce(0, (sum, hex) => sum + pips(hex.face)),
	)

/** Seat A after its roll, with every projected option taken away; tests add back what they need. */
export const actionsView = (
	turn: Partial<Omit<Actions, "kind">>,
	view: Partial<PlayerView> = {},
): PlayingBotView => {
	const base = playing({ game: afterRoll(), viewer: "A" })

	// The fixture always projects seat A's actions.
	if (base.view.turn.kind !== "actions") throw new Error("Expected actions")

	return {
		...base,
		view: {
			...base.view,
			...view,
			turn: {
				...base.view.turn,
				proposal: Option.none(),
				builds: [],
				maritime: [],
				buy: Option.none(),
				plays: [],
				...turn,
			},
		},
	}
}

export const tokenOf = (view: PlayingBotView) => {
	// Every fixture turn here carries an end-turn token.
	if (view.view.turn.kind !== "actions") throw new Error("Expected actions")

	return view.view.turn.endTurn.expected
}

export const withTurn = (
	base: PlayingBotView,
	turn: PlayerTurn,
	view: Partial<PlayerView> = {},
) => ({
	...base,
	view: { ...base.view, ...view, turn },
})

export const ownVertices = (view: PlayingBotView, seat: SeatId) =>
	Array.map(
		Array.filter(view.view.buildings, building => building.seat === seat),
		building => building.vertex,
	)

export const vertexOf = (id: VertexId) =>
	Option.getOrThrow(Array.findFirst(board.vertices, vertex => vertex.id === id))

/** The neighbours of `vertex`, one per edge, in edge order. */
export const neighbours = (id: VertexId) =>
	Array.flatMap(vertexOf(id).edges, edge =>
		Array.filter(
			Option.getOrThrow(Array.findFirst(board.edges, entry => entry.id === edge)).vertices,
			end => end !== id,
		),
	)

/** The first vertex with three edges, so it has a neighbour on every side. */
export const inland = (keep: (id: VertexId) => boolean) =>
	Option.getOrThrow(
		Array.findFirst(board.vertices, vertex => vertex.edges.length === 3 && keep(vertex.id)),
	)

export const allTrades = (expected: Actions["endTurn"]["expected"]) => {
	const { turn } = projectFor({ game: afterRoll(), viewer: "A" })

	// The fixture always projects seat A's actions.
	if (turn.kind !== "actions") throw new Error("Expected actions")
	const { rates } = turn

	return Array.flatMap(Resource.literals, give =>
		Array.map(
			Array.filter(Resource.literals, receive => receive !== give),
			receive =>
				({
					kind: "maritime",
					expected,
					terms: { give: { ...empty, [give]: rates[give] }, receive: { ...empty, [receive]: 1 } },
				}) as const,
		),
	)
}

/** Vertices of a way over the board, each joined to the next by one edge and touching no other. */
const way = (from: VertexId, steps: number): ReadonlyArray<VertexId> => {
	const path = [from]

	for (let step = 0; step < steps; step++) {
		const last = Array.getUnsafe(path, path.length - 1)

		// The board leaves a way on from everywhere the fixture starts.
		path.push(
			Option.getOrThrow(
				Array.findLast(
					neighbours(last),
					next =>
						!path.includes(next) &&
						Array.every(neighbours(next), near => near === last || !path.includes(near)),
				),
			),
		)
	}

	return path
}

/** Ten vertices in a row through the board, for seat A's roads and buildings. */
export const row = way(inland(() => true).id, 9)

export const stop = (index: number) => Array.getUnsafe(row, index)

export const at = (vertex: VertexId, seat: SeatId, kind: "settlement" | "city" = "settlement") => ({
	vertex,
	seat,
	kind,
})

/** Vertices away from the row, no two of them neighbours. */
export const elsewhere = Array.reduce(board.vertices, Array.empty<VertexId>(), (kept, { id }) =>
	Array.some([id, ...neighbours(id)], near => row.includes(near) || kept.includes(near))
		? kept
		: [...kept, id],
)

export const edgeBetween = (from: VertexId, to: VertexId): EdgeId =>
	Option.getOrThrow(
		Array.findFirst(
			board.edges,
			edge => edge.vertices.includes(from) && edge.vertices.includes(to),
		),
	).id

const rolledGame = afterRoll()

type Layout = {
	/** Seat A's hand. */
	readonly hand: Hand
	/** Seat A's development cards, ready to play. */
	readonly development: ReadonlyArray<DevelopmentCard>
	/** Knights seat A has played. */
	readonly knights: number
	/** Seat A's buildings. */
	readonly own: Game["buildings"]
	/** How many roads seat A has along the row. */
	readonly roads: number
	/** The buildings of seats B and C, with a road each. */
	readonly rivals: Game["buildings"]
	readonly awards: Game["awards"]
}

const plain: Layout = {
	hand: empty,
	development: [],
	knights: 0,
	own: [at(stop(0), "A"), at(stop(2), "A")],
	roads: 2,
	rivals: Array.map(["B", "B", "C", "C"] as const, (seat, index) =>
		at(Array.getUnsafe(elsewhere, index), seat),
	),
	awards: { longestRoad: Option.none(), largestArmy: Option.none() },
}

/** A game laid out by hand, in seat A's actions. Seats B and C hold one wool each. */
export const laidOutGame = (changes: Partial<Layout>): Game => {
	const { hand, development, knights, own, roads, rivals, awards } = { ...plain, ...changes }
	const played = Array.makeBy(knights, () => "knight" as const)
	const held = [...development, ...(knights === 0 ? [] : played)]

	// The deck holds every card that seat A does not.
	const remaining = Array.reduce(held, standardDeck(), (deck, card) =>
		Array.remove(deck, deck.indexOf(card)),
	)

	// The fixture's game is in seat A's turn.
	if (rolledGame.progress.kind !== "running") throw new Error("Expected a running game")

	return {
		...rolledGame,
		progress: { ...rolledGame.progress, remaining },
		awards,
		buildings: [...own, ...rivals],
		roads: [
			...Array.map(Array.range(1, roads), index => ({
				edge: edgeBetween(stop(index - 1), stop(index)),
				seat: "A" as const,
			})),
			...Array.map(rivals, ({ vertex, seat }) => ({
				edge: edgeBetween(vertex, Array.getUnsafe(neighbours(vertex), 0)),
				seat,
			})),
		],
		seats: Array.map(rolledGame.seats, ({ id }) => ({
			id,
			hand: id === "A" ? hand : { ...empty, wool: 1 },
			development: {
				ready: id === "A" ? development : [],
				new: [],
				played: id === "A" && knights > 0 ? played : [],
			},
		})),
	}
}

/** Seat A's view of that game: what the engine itself projects, so every attempt in it is legal. */
export const laidOut = (changes: Partial<Layout>): PlayingBotView =>
	playing({ game: laidOutGame(changes), viewer: "A" })

/** Lets the bot make seat A's moves through the engine until its turn or the game ends; lists them. */
export const playTurn = (start: Game) => {
	const moves: Array<TurnAttempt["kind"]> = []
	let game = start

	while (game.progress.kind === "running" && !moves.includes("end-turn")) {
		const move = act(playing({ game, viewer: "A" }))

		moves.push(move.kind)
		game = accepted(attemptTurn({ game, attempt: move }))
	}

	return { moves, game }
}
