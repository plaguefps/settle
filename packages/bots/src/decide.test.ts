import type { BotAttempt, BotView, PlacingBotView, PlayingBotView } from "./view"
import {
	attemptPlacement,
	attemptTurn,
	type BuildAttempt,
	createSetup,
	type Game,
	type PlayerTurn,
	type PlayerView,
	projectFor,
	projectPlacement,
	projectSetup,
	type ProposalContext,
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
	type HexId,
	type VertexId,
} from "@settle/game-model"
import { Array, Effect, Option, Order, pipe, Random, Record, Result } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { pips, resourceOf } from "./board"
import { decide } from "./decide"
import { contextOf, type Hand, minus, plus } from "./goal"
import { agrees, worth } from "./trade"
import { Weights } from "./weights"

/** Fixtures from real engine projections; each test narrows one to the decision under test. */
const board: Board = await Effect.runPromise(createBaseBoard({ seed: 31 }))

const placing = ({
	setup,
	viewer,
}: {
	readonly setup: Setup
	readonly viewer: SeatId
}): PlacingBotView => ({
	kind: "placing",
	viewer,
	board: setup.board,
	view: projectPlacement({ setup, viewer }),
})

const playing = ({
	game,
	viewer,
}: {
	readonly game: Game
	readonly viewer: SeatId
}): PlayingBotView => ({
	kind: "playing",
	viewer,
	board: game.board,
	view: projectFor({ game, viewer }),
})

const freshSetup = () => createSetup({ board, seatCount: 3, generation: 0 })

const accepted = (result: TurnResult): Game => {
	// A rejected fixture step must fail the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

/** A three-seat game after first-legal placement with its deck shuffled: seat A to roll. */
const awaitingRoll = (): Game => {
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
const afterRoll = (dice: readonly [1 | 2 | 3 | 4 | 5 | 6, 1 | 2 | 3 | 4 | 5 | 6] = [1, 2]) => {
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

const run = (view: BotView): Option.Option<BotAttempt> => Effect.runSync(decide(view))

const attempt = (view: BotView): BotAttempt => Option.getOrThrow(run(view))

/** The turn attempt a playing view yields. */
const act = (view: BotView): TurnAttempt => {
	const chosen = attempt(view)

	// Playing views only ever yield turn attempts.
	if ("placement" in chosen) throw new Error("Expected a turn attempt")

	return chosen
}

type Actions = Extract<PlayerTurn, { kind: "actions" }>

const empty = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

const hexPips = (vertex: VertexId) =>
	pipe(
		board.hexes,
		Array.filter(hex => hex.vertices.includes(vertex)),
		Array.reduce(0, (sum, hex) => sum + pips(hex.face)),
	)

/** Seat A after its roll, with every projected option taken away; tests add back what they need. */
const actionsView = (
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
				proposals: [],
				builds: [],
				maritime: [],
				buy: Option.none(),
				plays: [],
				...turn,
			},
		},
	}
}

const tokenOf = (view: PlayingBotView) => {
	// Every fixture turn here carries an end-turn token.
	if (view.view.turn.kind !== "actions") throw new Error("Expected actions")

	return view.view.turn.endTurn.expected
}

const withTurn = (base: PlayingBotView, turn: PlayerTurn, view: Partial<PlayerView> = {}) => ({
	...base,
	view: { ...base.view, ...view, turn },
})

const ownVertices = (view: PlayingBotView, seat: SeatId) =>
	Array.map(
		Array.filter(view.view.buildings, building => building.seat === seat),
		building => building.vertex,
	)

const vertexOf = (id: VertexId) =>
	Option.getOrThrow(Array.findFirst(board.vertices, vertex => vertex.id === id))

/** The neighbours of `vertex`, one per edge, in edge order. */
const neighbours = (id: VertexId) =>
	Array.flatMap(vertexOf(id).edges, edge =>
		Array.filter(
			Option.getOrThrow(Array.findFirst(board.edges, entry => entry.id === edge)).vertices,
			end => end !== id,
		),
	)

/** The first vertex with three edges, so it has a neighbour on every side. */
const inland = (keep: (id: VertexId) => boolean) =>
	Option.getOrThrow(
		Array.findFirst(board.vertices, vertex => vertex.edges.length === 3 && keep(vertex.id)),
	)

const allTrades = (expected: Actions["endTurn"]["expected"]) =>
	Array.flatMap(Resource.literals, give =>
		Array.map(
			Array.filter(Resource.literals, receive => receive !== give),
			receive =>
				({
					kind: "maritime",
					expected,
					terms: { give: { ...empty, [give]: 4 }, receive: { ...empty, [receive]: 1 } },
				}) as const,
		),
	)

describe("initial placement", () => {
	it("settles on the richer of two offered vertices, whichever is listed first", () => {
		const view = placing({ setup: freshSetup(), viewer: "A" })

		// Fresh setup always asks seat A for a settlement.
		if (view.view.progress.kind !== "settlement") throw new Error("Expected a settlement")

		const ranked = Array.sort(
			view.view.progress.legalVertices,
			Order.mapInput(Order.Number, hexPips),
		)

		const poor = Option.getOrThrow(Array.head(ranked))
		const rich = Option.getOrThrow(Array.last(ranked))

		for (const legalVertices of [
			[poor, rich],
			[rich, poor],
		]) {
			const narrowed = {
				...view,
				view: { ...view.view, progress: { ...view.view.progress, legalVertices } },
			}

			expect(attempt(narrowed)).toMatchObject({ placement: { kind: "settlement", vertex: rich } })
		}
	})

	it("places both rounds for every seat using only projected targets", () => {
		let setup = freshSetup()
		let placed = 0

		for (;;) {
			const owed = Array.getSomes(
				Array.map(["A", "B", "C"] as const, seat => run(placing({ setup, viewer: seat }))),
			)

			if (owed.length === 0) break
			// Exactly one seat owes a placement; the others are waiting.
			expect(owed).toHaveLength(1)
			const next = Option.getOrThrow(Array.head(owed))

			if (!("placement" in next)) throw new Error("Expected a placement")
			const result = attemptPlacement({ setup, attempt: next })

			expect(result.kind).toBe("accepted")

			if (result.kind === "accepted") setup = result.setup
			placed++
		}

		expect(placed).toBe(12)
	})

	it("owes nothing while another seat places", () => {
		expect(run(placing({ setup: freshSetup(), viewer: "B" }))).toEqual(Option.none())
	})
})

describe("before the roll", () => {
	it("rolls", () => {
		expect(act(playing({ game: awaitingRoll(), viewer: "A" }))).toMatchObject({ kind: "roll" })
	})

	it("plays a ready Knight first only when the robber blocks its own hex", () => {
		const base = playing({ game: awaitingRoll(), viewer: "A" })

		// The fixture gives seat A the roll.
		if (base.view.turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
		const { roll } = base.view.turn
		const knight = { kind: "play-knight", expected: roll.expected } as const
		const own = ownVertices(base, "A")

		const blocked = Option.getOrThrow(
			Array.findFirst(
				board.hexes,
				hex => hex.face.terrain !== "desert" && Array.some(own, v => hex.vertices.includes(v)),
			),
		).id

		const clear = Option.getOrThrow(
			Array.findFirst(board.hexes, hex =>
				Array.every(base.view.buildings, building => !hex.vertices.includes(building.vertex)),
			),
		).id

		const turn = { kind: "awaiting-roll", roll, plays: [knight] } as const

		expect(act(withTurn(base, turn, { robber: blocked }))).toEqual(knight)
		expect(act(withTurn(base, turn, { robber: clear }))).toEqual(roll)
	})

	it("rolls rather than play a Knight when the robber sits on the desert beside it", () => {
		const base = playing({ game: awaitingRoll(), viewer: "A" })

		// The fixture gives seat A the roll.
		if (base.view.turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
		const { roll } = base.view.turn
		const knight = { kind: "play-knight", expected: roll.expected } as const
		const desert = Option.getOrThrow(Array.findFirst(board.hexes, hex => pips(hex.face) === 0))
		const vertex = Option.getOrThrow(Array.head(desert.vertices))
		const buildings = [{ vertex, seat: "A", kind: "settlement" }] as const
		const turn = { kind: "awaiting-roll", roll, plays: [knight] } as const

		expect(act(withTurn(base, turn, { robber: desert.id, buildings }))).toEqual(roll)
	})
})

describe("after the roll", () => {
	const hand = { lumber: 3, wool: 3, grain: 3, brick: 3, ore: 3 }

	const offered = (view: PlayingBotView) => {
		const expected = tokenOf(view)
		const own = Option.getOrThrow(Array.head(ownVertices(view, "A")))

		const free = Option.getOrThrow(
			Array.findFirst(
				board.vertices,
				vertex => !Array.some(view.view.buildings, building => building.vertex === vertex.id),
			),
		).id

		const road = Option.getOrThrow(
			Array.findFirst(board.edges, edge => edge.vertices.includes(free)),
		).id

		const city: BuildAttempt = { kind: "build", expected, target: { kind: "city", vertex: own } }

		const settlement: BuildAttempt = {
			kind: "build",
			expected,
			target: { kind: "settlement", vertex: free },
		}

		const roadBuild: BuildAttempt = {
			kind: "build",
			expected,
			target: { kind: "road", edge: road },
		}

		return { city, settlement, road: roadBuild }
	}

	it("builds a city before a settlement, and a settlement before a road", () => {
		const probe = actionsView({})
		const { city, settlement, road } = offered(probe)
		const own = { ...probe.view.own, hand }

		expect(act(actionsView({ builds: [road, settlement, city] }, { own }))).toEqual(city)
		expect(act(actionsView({ builds: [road, settlement] }, { own }))).toEqual(settlement)
	})

	it("ends the turn when nothing is offered", () => {
		const view = actionsView({})

		expect(act(view)).toMatchObject({ kind: "end-turn" })
	})

	it("buys a development card when the purchase does not set its goal back", () => {
		const view = actionsView({})
		const buy = { kind: "buy-development", expected: tokenOf(view) } as const

		const rich = actionsView(
			{ buy: Option.some(buy) },
			{ own: { ...view.view.own, hand: { ...empty, ore: 4, wool: 2, grain: 4 } } },
		)

		expect(act(rich)).toEqual(buy)

		// Buying with one ore and two grain would leave a city further away.
		const saving = actionsView(
			{ buy: Option.some(buy) },
			{ own: { ...view.view.own, hand: { ...empty, ore: 1, wool: 1, grain: 2 } } },
		)

		expect(act(saving)).toMatchObject({ kind: "end-turn" })
	})

	it("trades surplus with the bank toward its goal and never below its reserve", () => {
		const view = actionsView({})
		const expected = tokenOf(view)

		const maritime = allTrades(expected)

		// One grain short of a city, five spare lumber.
		const own = { ...view.view.own, hand: { ...empty, ore: 3, grain: 1, lumber: 5 } }

		expect(act(actionsView({ maritime }, { own }))).toMatchObject({
			kind: "maritime",
			terms: { give: { lumber: 4 }, receive: { grain: 1 } },
		})

		// Without spare cards it keeps its hand rather than trade away ore it needs.
		const short = { ...view.view.own, hand: { ...empty, ore: 4, grain: 1 } }

		expect(act(actionsView({ maritime }, { own: short }))).toMatchObject({ kind: "end-turn" })
	})

	it("does not plan a road past an opponent's building at the end of its own road", () => {
		const view = actionsView({})
		const city = inland(() => true)
		const road = Option.getOrThrow(Array.head(city.edges))
		const opponent = Option.getOrThrow(Array.head(neighbours(city.id)))

		const buildings = [
			{ vertex: city.id, seat: "A", kind: "city" },
			{ vertex: opponent, seat: "B", kind: "settlement" },
		] as const

		// Its only road ends at the opponent; the opponent's roads hold the city's other edges.
		const roads = [
			{ edge: road, seat: "A" as const },
			...Array.map(Array.drop(city.edges, 1), edge => ({ edge, seat: "B" as const })),
		]

		// Lumber would complete a road; ore completes a development card.
		const own = { ...view.view.own, hand: { ...empty, brick: 6, wool: 1, grain: 1 } }

		const maritime = allTrades(tokenOf(view))

		expect(act(actionsView({ maritime }, { own, buildings, roads }))).toMatchObject({
			kind: "maritime",
			terms: { give: { brick: 4 }, receive: { ore: 1 } },
		})
	})

	it("builds no road whose far end leads nowhere open", () => {
		const probe = actionsView({})
		const expected = tokenOf(probe)
		const home = inland(id => Array.every(neighbours(id), next => neighbours(next).length === 3))
		const toward = Option.getOrThrow(Array.get(home.edges, 0))
		const open = Option.getOrThrow(Array.get(home.edges, 1))
		const far = Option.getOrThrow(Array.head(neighbours(home.id)))
		const beyond = Array.filter(neighbours(far), vertex => vertex !== home.id)

		const buildings = [
			{ vertex: home.id, seat: "A" as const, kind: "settlement" as const },
			...Array.map(beyond, vertex => ({ vertex, seat: "B" as const, kind: "settlement" as const })),
		]

		const build = (edge: EdgeId): BuildAttempt => ({
			kind: "build",
			expected,
			target: { kind: "road", edge },
		})

		const own = { ...probe.view.own, hand: { ...empty, lumber: 2, brick: 2 } }

		const view = (edge: EdgeId) =>
			actionsView({ builds: [build(edge)] }, { own, buildings, roads: [] })

		expect(act(view(toward))).toMatchObject({ kind: "end-turn" })
		expect(act(view(open))).toEqual(build(open))
	})

	const edgeBetween = (from: VertexId, to: VertexId) =>
		Option.getOrThrow(
			Array.findFirst(
				board.edges,
				edge => edge.vertices.includes(from) && edge.vertices.includes(to),
			),
		).id

	/** Seat A holding one road's cards, offered only a road between `from` and `to`. */
	const offeredRoad = (from: VertexId, to: VertexId, view: Partial<PlayerView>) => {
		const probe = actionsView({})
		const own = { ...probe.view.own, hand: { ...empty, lumber: 2, brick: 2 } }

		return actionsView(
			{
				builds: [
					{
						kind: "build",
						expected: tokenOf(probe),
						target: { kind: "road", edge: edgeBetween(from, to) },
					},
				],
			},
			{ own, ...view },
		)
	}

	/** An inland vertex whose neighbours, and theirs, all have three neighbours. */
	const deepInland = () =>
		inland(id =>
			Array.every(neighbours(id), next =>
				Array.every(neighbours(next), far => neighbours(far).length === 3),
			),
		)

	it("builds no road into an opponent's settlement", () => {
		const home = deepInland()
		const mid = Option.getOrThrow(Array.head(neighbours(home.id)))
		const opponent = Option.getOrThrow(Array.findFirst(neighbours(mid), id => id !== home.id))

		const view = offeredRoad(mid, opponent, {
			buildings: [
				{ vertex: home.id, seat: "A", kind: "settlement" },
				{ vertex: opponent, seat: "B", kind: "settlement" },
			],
			roads: [{ edge: edgeBetween(home.id, mid), seat: "A" }],
		})

		expect(act(view)).toMatchObject({ kind: "end-turn" })
	})

	it("builds no road whose far end leads only back into its own network", () => {
		// The far end touches its settlement and two of its roads, so it is no spot itself.
		const far = deepInland()
		const side = (index: number) => Option.getOrThrow(Array.get(neighbours(far.id), index))
		const [near, settled, roadEnd] = [side(0), side(1), side(2)]

		const beyond = (vertex: VertexId) =>
			Option.getOrThrow(Array.findFirst(neighbours(vertex), id => id !== far.id))

		const view = offeredRoad(near, far.id, {
			buildings: [{ vertex: settled, seat: "A", kind: "settlement" }],
			roads: [
				{ edge: edgeBetween(near, beyond(near)), seat: "A" },
				{ edge: edgeBetween(roadEnd, beyond(roadEnd)), seat: "A" },
			],
		})

		expect(act(view)).toMatchObject({ kind: "end-turn" })
	})
})

describe("development cards", () => {
	it("plays Year of Plenty for the cards its goal lacks", () => {
		const view = actionsView({})
		const expected = tokenOf(view)
		const own = { ...view.view.own, hand: { ...empty, ore: 3 } }
		const bricks = { kind: "play-year-of-plenty", expected, cards: { ...empty, brick: 2 } } as const
		const grain = { kind: "play-year-of-plenty", expected, cards: { ...empty, grain: 2 } } as const

		expect(act(actionsView({ plays: [bricks, grain] }, { own }))).toEqual(grain)
	})

	it("plays Monopoly only when opponents hold enough of the resource", () => {
		const view = actionsView({})
		const expected = tokenOf(view)
		const ore = { kind: "play-monopoly", expected, resource: "ore" } as const
		const wool = { kind: "play-monopoly", expected, resource: "wool" } as const
		const own = { ...view.view.own, hand: empty }

		// Nineteen of each exist: a bank of 12 ore and an empty hand leave 7 with opponents.
		const bank = { lumber: 19, wool: 18, grain: 19, brick: 19, ore: 12 }

		expect(act(actionsView({ plays: [wool, ore] }, { own, bank }))).toEqual(ore)

		const scarce = { ...bank, ore: 17 }

		expect(act(actionsView({ plays: [wool, ore] }, { own, bank: scarce }))).toMatchObject({
			kind: "end-turn",
		})
	})

	it("plays Monopoly on a qualifying resource when a needed one falls short", () => {
		const view = actionsView({})
		const expected = tokenOf(view)
		const grain = { kind: "play-monopoly", expected, resource: "grain" } as const
		const wool = { kind: "play-monopoly", expected, resource: "wool" } as const
		// One grain short of a city.
		const own = { ...view.view.own, hand: { ...empty, ore: 3, grain: 1 } }
		// Opponents hold 3 grain, doubled because the goal needs it, and 4 wool.
		const bank = { lumber: 19, wool: 15, grain: 15, brick: 19, ore: 16 }

		expect(act(actionsView({ plays: [grain, wool] }, { own, bank }))).toEqual(wool)
	})

	it("plays Road Building and then places its free roads from the projected edges", () => {
		const view = actionsView({})
		const expected = tokenOf(view)
		const roadBuilding = { kind: "play-road-building", expected } as const

		expect(act(actionsView({ plays: [roadBuilding] }))).toEqual(roadBuilding)

		const roads = Array.map(Array.take(board.edges, 3), edge => ({
			kind: "free-road" as const,
			expected,
			edge: edge.id,
		}))

		const chosen = act(withTurn(view, { kind: "free-roads", roads }))

		expect(roads).toContainEqual(chosen)
	})

	it("plays a ready Knight after the roll when nothing better applies", () => {
		const view = actionsView({})
		const knight = { kind: "play-knight", expected: tokenOf(view) } as const

		expect(act(actionsView({ plays: [knight] }))).toEqual(knight)
	})
})

describe("seven", () => {
	const base = () => actionsView({})

	it("discards exactly the required count, from what it holds most of", () => {
		const view = base()
		const expected = tokenOf(view)
		const own = { ...view.view.own, hand: { ...empty, ore: 5, grain: 2, wool: 1, lumber: 1 } }
		const discard = act(withTurn(view, { kind: "discarding", expected, required: 4 }, { own }))

		expect(discard).toEqual({ kind: "discard", expected, cards: { ...empty, ore: 3, grain: 1 } })
	})

	it("discards the required count for every hand sample", () => {
		const view = base()
		const expected = tokenOf(view)

		for (let sample = 0; sample < 200; sample++) {
			const hand = {
				lumber: sample % 5,
				wool: (sample * 7) % 6,
				grain: (sample * 3) % 4,
				brick: (sample * 11) % 5,
				ore: (sample * 13) % 7,
			}

			const size = Array.reduce(Resource.literals, 0, (sum, r) => sum + hand[r])

			if (size < 8) continue
			const required = Math.floor(size / 2)
			const own = { ...view.view.own, hand }
			const result = act(withTurn(view, { kind: "discarding", expected, required }, { own }))

			if (result.kind !== "discard") throw new Error("Expected a discard")

			expect(Array.reduce(Resource.literals, 0, (sum, r) => sum + result.cards[r])).toBe(required)
			expect(Array.every(Resource.literals, r => result.cards[r] <= hand[r])).toBe(true)
		}
	})

	const robberMoves = (view: PlayingBotView, hexes: ReadonlyArray<HexId>) =>
		Array.map(hexes, hex => ({
			kind: "move-robber" as const,
			expected: tokenOf(view),
			target: { kind: "hex" as const, hex },
		}))

	it("never moves the robber onto its own hex while another hex is offered", () => {
		const view = base()

		const moves = robberMoves(
			view,
			Array.map(
				Array.filter(board.hexes, hex => hex.id !== view.view.robber),
				hex => hex.id,
			),
		)

		const own = ownVertices(view, "A")
		const chosen = act(withTurn(view, { kind: "moving-robber", moves }))

		if (chosen.kind !== "move-robber") throw new Error("Expected a robber move")
		const hex = Option.getOrThrow(Array.findFirst(board.hexes, hex => hex.id === chosen.target.hex))

		expect(Array.some(own, vertex => hex.vertices.includes(vertex))).toBe(false)
	})

	it("blocks the leader when two hexes produce alike", () => {
		const view = base()

		// Two non-adjacent hexes with the same number, each holding one opponent settlement.
		const numbered = Array.filter(
			board.hexes,
			hex => hex.id !== view.view.robber && pips(hex.face) > 0,
		)

		const [first, second] = Option.getOrThrow(
			Array.findFirst(
				Array.flatMap(numbered, left => Array.map(numbered, right => [left, right] as const)),
				([left, right]) =>
					left.id < right.id &&
					pips(left.face) === pips(right.face) &&
					!Array.some(right.vertices, vertex => left.vertices.includes(vertex)),
			),
		)

		const buildings = [
			{
				vertex: Option.getOrThrow(Array.head(first.vertices)),
				seat: "B" as const,
				kind: "settlement" as const,
			},
			{
				vertex: Option.getOrThrow(Array.head(second.vertices)),
				seat: "C" as const,
				kind: "settlement" as const,
			},
		]

		const seats = Array.map(view.view.seats, seat => ({
			...seat,
			points: seat.id === "C" ? 6 : 2,
			handCount: 3,
		}))

		const moves = robberMoves(view, [first.id, second.id])

		expect(act(withTurn(view, { kind: "moving-robber", moves }, { buildings, seats }))).toEqual(
			Option.getOrThrow(Array.last(moves)),
		)
	})

	it("steals from the victim holding the most cards", () => {
		const view = base()
		const expected = tokenOf(view)

		const seats = Array.map(view.view.seats, seat => ({
			...seat,
			handCount: seat.id === "C" ? 5 : 2,
		}))

		const choices = Array.map(["B", "C"] as const, victim => ({
			kind: "choose-victim" as const,
			expected,
			victim,
		}))

		expect(act(withTurn(view, { kind: "choosing-victim", choices }, { seats }))).toMatchObject({
			victim: "C",
		})
	})
})

describe("trades with seats", () => {
	const cards = (some: Partial<Hand>): Hand => ({ ...empty, ...some })

	const grainHex = Option.getOrThrow(
		Array.findFirst(
			board.hexes,
			hex =>
				Option.contains(resourceOf(hex.face), "grain") &&
				// Seat A's own buildings stay where they are.
				Array.every(hex.vertices, vertex => !ownVertices(actionsView({}), "A").includes(vertex)),
		),
	)

	/**
	 * Seat A's actions with `hand`. It has no road left to build, so it saves for a city, and seats
	 * B and C each have a settlement that brings grain.
	 */
	const holding = (hand: Hand, turn: Partial<Omit<Actions, "kind">> = {}): PlayingBotView => {
		const base = actionsView(turn)

		return {
			...base,
			view: {
				...base.view,
				own: { ...base.view.own, hand },
				seats: Array.map(base.view.seats, seat =>
					seat.id === "A" ? { ...seat, supply: { ...seat.supply, roads: 0 } } : seat,
				),
				buildings: [
					...Array.filter(base.view.buildings, ({ seat }) => seat === "A"),
					...Array.map(["B", "C"] as const, (seat, index) => ({
						vertex: Array.getUnsafe(grainHex.vertices, index * 2),
						seat,
						kind: "settlement" as const,
					})),
				],
			},
		}
	}

	const pointsOf = (view: PlayerView, id: SeatId, points: number) =>
		Array.map(view.seats, seat => (seat.id === id ? { ...seat, points } : seat))

	/** Seat A answering seat B's offer to give `gets` for `pays`. */
	const answering = ({
		hand,
		pays,
		gets,
		points,
		affordable,
	}: {
		readonly hand: Hand
		readonly pays: Hand
		readonly gets: Hand
		readonly points: number
		readonly affordable: boolean
	}) => {
		const base = holding(hand)
		const expected = tokenOf(base)

		// The fixture's phase is seat A's actions.
		if (base.view.phase.kind !== "actions") throw new Error("Expected actions")

		return act(
			withTurn(
				base,
				{
					kind: "responding",
					accept: affordable ? Option.some({ kind: "accept-trade", expected }) : Option.none(),
					rejection: affordable ? Option.none() : Option.some({ kind: "unaffordable" }),
					counter: Option.some(expected),
					close: { kind: "close-trade", expected },
				},
				{
					phase: {
						...base.view.phase,
						offer: Option.some({ from: "B", to: "A", terms: { give: gets, receive: pays } }),
					},
					seats: pointsOf(base.view, "B", points),
				},
			),
		).kind
	}

	/** A city's worth but one grain, with lumber to spare, and a partner far from winning. */
	const near = { hand: cards({ ore: 3, grain: 1, lumber: 3 }), points: 2, affordable: true }

	it("accepts a fair trade that brings its goal closer, for one card or for two", () => {
		const gets = cards({ grain: 1 })

		expect(answering({ ...near, pays: cards({ lumber: 1 }), gets })).toBe("accept-trade")
		expect(answering({ ...near, pays: cards({ lumber: 2 }), gets })).toBe("accept-trade")
	})

	it("declines a trade that does not help, and one that costs its goal as much as it brings", () => {
		const brick = { pays: cards({ lumber: 1 }), gets: cards({ brick: 1 }) }
		const ore = { pays: cards({ ore: 1 }), gets: cards({ grain: 1 }) }

		expect(answering({ ...near, ...brick })).toBe("close-trade")
		expect(answering({ ...near, ...ore })).toBe("close-trade")
	})

	it("declines a trade that costs two cards more than it brings", () => {
		const terms = { pays: cards({ lumber: 3 }), gets: cards({ grain: 1 }) }

		expect(answering({ ...near, ...terms })).toBe("close-trade")
	})

	it("declines an offer it cannot pay", () => {
		const terms = { pays: cards({ wool: 1 }), gets: cards({ grain: 1 }) }

		expect(answering({ ...near, ...terms, affordable: false })).toBe("close-trade")
	})

	it("declines a seat that shows as many points as the limit", () => {
		const fair = { ...near, pays: cards({ lumber: 1 }), gets: cards({ grain: 1 }) }

		expect(answering({ ...fair, points: Weights.tradePointsLimit - 1 })).toBe("accept-trade")
		expect(answering({ ...fair, points: Weights.tradePointsLimit })).toBe("close-trade")
	})

	/** The cards seat A and its partner could swap: up to three of one resource each way. */
	const swaps = Array.flatMap(Resource.literals, give =>
		Array.flatMap(Resource.literals, receive =>
			give === receive
				? []
				: Array.flatMap([1, 2, 3], out =>
						Array.map([1, 2, 3], back => ({
							give: cards({ [give]: out }),
							receive: cards({ [receive]: back }),
						})),
					),
		),
	)

	const holds = (hand: Hand, some: Hand) =>
		Array.every(Resource.literals, resource => hand[resource] >= some[resource])

	it("never agrees to a run of trades that does not raise what its hand is worth at every step", () => {
		let agreed = 0

		const walk = Effect.gen(function* () {
			let hand: Hand = {
				lumber: yield* Random.nextIntBetween(0, 5),
				wool: yield* Random.nextIntBetween(0, 5),
				grain: yield* Random.nextIntBetween(0, 5),
				brick: yield* Random.nextIntBetween(0, 5),
				ore: yield* Random.nextIntBetween(0, 5),
			}

			const seen = [hand]
			// Reading the board is the slow part, and only a new hand changes the context.
			let context = contextOf(holding(hand))

			for (let step = 0; step < 60; step++) {
				const { give, receive } = yield* Random.choice(swaps).pipe(Effect.orDie)

				if (!holds(hand, give) || !agrees({ context, partner: "B", give, receive })) continue
				const next = pipe(hand, minus(give), plus(receive))

				expect(worth(context)(next)).toBeGreaterThan(worth(context)(hand))
				// So no hand comes round again, however the offers are ordered.
				expect(seen).not.toContainEqual(next)
				seen.push(next)
				hand = next
				context = contextOf(holding(hand))
				agreed++
			}
		})

		for (let seed = 1; seed <= 40; seed++) Effect.runSync(walk.pipe(Random.withSeed(seed)))
		expect(agreed).toBeGreaterThan(40)
	})

	const asking = (view: PlayingBotView) => {
		const expected = tokenOf(view)

		return Array.map(["B", "C"] as const, (to): ProposalContext => ({ expected, to }))
	}

	const proposals = asking(actionsView({}))

	it("offers spare cards for the one its goal lacks, and the offer passes its own test", () => {
		const view = holding(near.hand, { proposals })
		const offer = act(view)

		// One grain is missing and three lumber are spare.
		if (offer.kind !== "propose-trade") throw new Error(`Expected an offer, not ${offer.kind}`)
		expect(offer.terms).toEqual({ give: cards({ lumber: 2 }), receive: cards({ grain: 1 }) })
		expect(
			agrees({
				context: contextOf(view),
				partner: offer.to,
				give: offer.terms.give,
				receive: offer.terms.receive,
			}),
		).toBe(true)
	})

	it("passes its own test with every offer it makes from any hand near a goal", () => {
		let offered = 0

		for (const a of Resource.literals)
			for (const b of Resource.literals)
				for (const [more, less] of [
					[1, 1],
					[3, 1],
					[4, 2],
				] as const) {
					const hand = pipe(cards({ ore: 2, grain: 1 }), plus(cards({ [a]: more })))
					const view = holding(plus(cards({ [b]: less }))(hand), { proposals })
					const offer = act(view)

					if (offer.kind !== "propose-trade") continue
					offered++
					const { give, receive } = offer.terms
					expect(holds(view.view.own.hand, give)).toBe(true)
					expect(agrees({ context: contextOf(view), partner: offer.to, give, receive })).toBe(true)
				}

		expect(offered).toBeGreaterThan(5)
	})

	it("gives one card where its port gives the bank two for one", () => {
		const base = actionsView({})

		// The fixture's turn is seat A's actions.
		if (base.view.turn.kind !== "actions") throw new Error("Expected actions")
		const rates = { ...base.view.turn.rates, lumber: 2 as const }

		expect(act(holding(near.hand, { proposals, rates }))).toMatchObject({
			kind: "propose-trade",
			terms: { give: cards({ lumber: 1 }), receive: cards({ grain: 1 }) },
		})
	})

	it("makes no offer with nothing to spare, or while its goal is far", () => {
		expect(act(holding(cards({ ore: 3, grain: 1 }), { proposals })).kind).toBe("end-turn")
		expect(act(holding(cards({ lumber: 3 }), { proposals })).kind).toBe("end-turn")
	})

	it("asks only seats its view lets it ask, below the points limit, that hold a card and produce the one it wants", () => {
		const view = holding(near.hand, { proposals })

		const asked = (
			seats: PlayerView["seats"],
			offered: ReadonlyArray<ProposalContext> = proposals,
		) => {
			const attempt = act(withTurn(view, { ...turnOf(view), proposals: offered }, { seats }))

			return attempt.kind === "propose-trade" ? Option.some(attempt.to) : Option.none()
		}

		const first = Option.getOrThrow(asked(view.view.seats))
		const others = Array.filter(proposals, ({ to }) => to !== first)

		const other = Option.map(Array.head(others), ({ to }) => to)
		expect(asked(view.view.seats, others)).toEqual(other)
		expect(asked(view.view.seats, [])).toEqual(Option.none())
		expect(asked(pointsOf(view.view, first, Weights.tradePointsLimit))).toEqual(other)

		const without = (id: SeatId) =>
			Array.map(view.view.seats, seat => (seat.id === id ? { ...seat, handCount: 0 } : seat))

		expect(asked(without(first))).toEqual(other)

		// With no building on the board but its own, nobody produces anything.
		const buildings = Array.filter(view.view.buildings, ({ seat }) => seat === "A")
		expect(act({ ...view, view: { ...view.view, buildings } }).kind).not.toBe("propose-trade")
	})

	it("offers before it trades with the bank", () => {
		const hand = cards({ ore: 3, grain: 1, lumber: 5 })
		const maritime = allTrades(tokenOf(actionsView({})))

		expect(act(holding(hand, { proposals, maritime })).kind).toBe("propose-trade")
		expect(act(holding(hand, { maritime })).kind).toBe("maritime")
	})

	function turnOf(view: PlayingBotView) {
		// Every view here is seat A's actions.
		if (view.view.turn.kind !== "actions") throw new Error("Expected actions")

		return view.view.turn
	}
})

describe("idle seats", () => {
	it("offers nothing on another seat's turn, and waits for the answer to its own offer", () => {
		const view = actionsView({})
		const expected = tokenOf(view)

		expect(run(withTurn(view, { kind: "proposing", proposals: [{ expected, to: "A" }] }))).toEqual(
			Option.none(),
		)
		expect(
			run(withTurn(view, { kind: "offering", close: { kind: "close-trade", expected } })),
		).toEqual(Option.none())
	})

	it("owes nothing when the view hands it no decision", () => {
		expect(run(withTurn(actionsView({}), { kind: "none" }))).toEqual(Option.none())
		expect(run({ kind: "lobby" })).toEqual(Option.none())
		expect(run(playing({ game: afterRoll(), viewer: "B" }))).toEqual(Option.none())
	})
})

describe("privacy", () => {
	it("accepts only a seat's own projected view", () => {
		const game = afterRoll()
		const setup = freshSetup()

		// Type-level guards: none of these values is a seat view, so none compiles.
		// @ts-expect-error A full Game holds every hand and the deck order.
		const fromGame = () => decide(game)
		// @ts-expect-error A Setup is the unprojected placement state.
		const fromSetup = () => decide(setup)
		// @ts-expect-error A room-like record carrying the game instead of a projected view.
		const fromRoom = () => decide({ kind: "playing", viewer: "A", board, game })

		expect([fromGame, fromSetup, fromRoom]).toHaveLength(3)

		// What it does accept holds no other seat's hand or development cards.
		const view = playing({ game, viewer: "A" }).view

		expect(Array.sort(Record.keys(view.own), Order.String)).toEqual(["development", "hand", "id"])
		expect(view.own.id).toBe("A")
		expect(Array.every(view.seats, seat => !("hand" in seat) && !("development" in seat))).toBe(
			true,
		)
	})
})
