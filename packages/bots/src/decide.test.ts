import type { BotAttempt, PlayingBotView } from "./view"
import {
	attemptPlacement,
	type BuildAttempt,
	type ConfirmTradeAttempt,
	type PlayerView,
	type SeatId,
	standardRules,
	type TradeOffer,
	type TradeResponse,
	type TurnAttempt,
} from "@settle/game-engine"
import { type EdgeId, Resource, type HexId, type VertexId } from "@settle/game-model"
import { Array, Effect, Option, Order, pipe, Random, Record } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { pips, resourceOf } from "./board"
import { decide } from "./decide"
import { contextOf, worth } from "./goal"
import { type Hand, minus, plus } from "./hand"
import { agrees } from "./trade"
import {
	board,
	placing,
	playing,
	freshSetup,
	awaitingRoll,
	afterRoll,
	run,
	attempt,
	act,
	type Actions,
	empty,
	hexPips,
	actionsView,
	edgeBetween,
	laidOut,
	tokenOf,
	withTurn,
	ownVertices,
	neighbours,
	inland,
	allTrades,
} from "./view-fixture"
import { Weights } from "./weights"

/** The points from which an opponent is too close to winning to trade with. */
const tradePointsLimit = standardRules.pointsToWin - Weights.tradePointsShort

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
	const built = (attempt: TurnAttempt) =>
		attempt.kind === "build" ? attempt.target.kind : attempt.kind

	it("builds what scores before a road, and a road toward a spot when nothing can score", () => {
		const hand = { lumber: 3, wool: 3, grain: 3, brick: 3, ore: 3 }

		expect(built(act(laidOut({ hand })))).toBe("city")
		expect(built(act(laidOut({ hand: { ...empty, lumber: 1, brick: 1 } })))).toBe("road")
	})

	it("ends the turn when nothing is offered", () => {
		const view = actionsView({})

		expect(act(view)).toMatchObject({ kind: "end-turn" })
	})

	it("buys a development card with what its city leaves over, not with the city's cards", () => {
		expect(act(laidOut({ hand: { ...empty, ore: 4, wool: 1, grain: 3 } }))).toMatchObject({
			target: { kind: "city" },
		})
		expect(act(laidOut({ hand: { ...empty, ore: 3, wool: 1, grain: 2 } }))).toMatchObject({
			target: { kind: "city" },
		})
		expect(act(laidOut({ hand: { ...empty, ore: 1, wool: 1, grain: 1 } })).kind).toBe(
			"buy-development",
		)
	})

	it("trades surplus with the bank toward its goal and keeps the cards its goal needs", () => {
		const view = actionsView({})
		const expected = tokenOf(view)

		const maritime = allTrades(expected)

		// One grain short of a city, five spare lumber.
		const own = { ...view.view.own, hand: { ...empty, ore: 3, grain: 1, lumber: 5 } }

		expect(act(actionsView({ maritime }, { own }))).toMatchObject({
			kind: "maritime",
			terms: { give: { lumber: 3 }, receive: { grain: 1 } },
		})

		// The port takes three of a kind, and the ore is for the city.
		const short = { ...view.view.own, hand: { ...empty, ore: 3, grain: 1 } }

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
			terms: { give: { brick: 3 }, receive: { ore: 1 } },
		})
	})

	it("builds no road whose far end leads nowhere open", () => {
		const probe = actionsView({})
		const expected = tokenOf(probe)
		const home = inland(id => Array.every(neighbours(id), next => neighbours(next).length === 3))
		const toward = Option.getOrThrow(Array.get(home.edges, 0))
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

		const view = (edges: ReadonlyArray<EdgeId>) =>
			actionsView({ builds: Array.map(edges, build) }, { own, buildings, roads: [] })

		expect(act(view([toward]))).toMatchObject({ kind: "end-turn" })
		const chosen = act(view(home.edges))

		expect(built(chosen)).toBe("road")
		expect(chosen).not.toEqual(build(toward))
	})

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

	it("asks a hidden bank for two of a kind only from a pile that surely holds them", () => {
		const view = actionsView({})
		const expected = tokenOf(view)
		const { piles, rules } = view.view
		const own = { ...view.view.own, hand: { ...empty, ore: 3 } }
		const grain = { kind: "play-year-of-plenty", expected, cards: { ...empty, grain: 2 } } as const

		const thin = (pile: 1 | 2) =>
			act(
				actionsView(
					{ plays: [grain] },
					{ own, bank: Option.none(), piles: { ...piles, grain: pile } },
				),
			)

		// One point short, a city paid for by the card wins at once, which is a decision of its own.
		const pointsToWin = rules.pointsToWin - contextOf(view).need + 1

		const wins = (pile: 1 | 2) =>
			act(
				actionsView(
					{ plays: [grain] },
					{
						own,
						bank: Option.none(),
						piles: { ...piles, grain: pile },
						rules: { ...rules, pointsToWin },
					},
				),
			)

		expect(wins(2)).toEqual(grain)
		expect(wins(1)).not.toEqual(grain)

		expect(thin(2)).toEqual(grain)
		expect(thin(1)).toMatchObject({ kind: "end-turn" })
	})

	it("plays Monopoly only when opponents hold enough of the resource", () => {
		const view = actionsView({})
		const expected = tokenOf(view)
		const ore = { kind: "play-monopoly", expected, resource: "ore" } as const
		const wool = { kind: "play-monopoly", expected, resource: "wool" } as const
		const own = { ...view.view.own, hand: empty }

		// Nineteen of each exist: a bank of 12 ore and an empty hand leave 7 with opponents.
		const bank = { lumber: 19, wool: 18, grain: 19, brick: 19, ore: 12 }

		expect(act(actionsView({ plays: [wool, ore] }, { own, bank: Option.some(bank) }))).toEqual(ore)

		const scarce = { ...bank, ore: 17 }

		expect(
			act(actionsView({ plays: [wool, ore] }, { own, bank: Option.some(scarce) })),
		).toMatchObject({
			kind: "end-turn",
		})
	})

	it("plays Monopoly for the resource that pays for its goal, though another brings more", () => {
		const view = actionsView({})
		const expected = tokenOf(view)
		const grain = { kind: "play-monopoly", expected, resource: "grain" } as const
		const wool = { kind: "play-monopoly", expected, resource: "wool" } as const
		// One grain short of a city.
		const own = { ...view.view.own, hand: { ...empty, ore: 3, grain: 1 } }
		// Opponents hold 3 grain, fewer than Monopoly needs for its own sake, and 4 wool.
		const bank = { lumber: 19, wool: 15, grain: 15, brick: 19, ore: 16 }

		expect(act(actionsView({ plays: [grain, wool] }, { own, bank: Option.some(bank) }))).toEqual(
			grain,
		)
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

	it("discards exactly the required count, and keeps a city whole", () => {
		const view = base()
		const expected = tokenOf(view)
		const own = { ...view.view.own, hand: { ...empty, ore: 5, grain: 2, wool: 1, lumber: 1 } }
		const discard = act(withTurn(view, { kind: "discarding", expected, required: 4 }, { own }))

		expect(discard).toEqual({
			kind: "discard",
			expected,
			cards: { ...empty, ore: 2, wool: 1, lumber: 1 },
		})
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

	type TradeAnswerCase = {
		readonly hand: Hand
		readonly pays: Hand
		readonly gets: Hand
		readonly points: number
		readonly affordable: boolean
		readonly current: TradeResponse
	}

	/** Seat A answering seat B's open offer to give `gets` for `pays`. */
	const answering = ({ hand, pays, gets, points, affordable, current }: TradeAnswerCase) => {
		const base = holding(hand)
		const expected = tokenOf(base)

		// The fixture's phase is seat A's actions.
		if (base.view.phase.kind !== "actions") throw new Error("Expected actions")

		const offer: TradeOffer = {
			from: "B",
			terms: { give: gets, receive: pays },
			openedRevision: expected.revision,
			responses: [
				{ seat: "A", response: current },
				{ seat: "C", response: { kind: "pending" } },
			],
		}

		return run(
			withTurn(
				base,
				{
					kind: "responding",
					current,
					accept: affordable
						? Option.some({ kind: "respond-trade", expected, response: { kind: "accepted" } })
						: Option.none(),
					rejection: affordable ? Option.none() : Option.some({ kind: "unaffordable" }),
					decline: { kind: "respond-trade", expected, response: { kind: "declined" } },
					counter: Option.some(expected),
				},
				{
					phase: { ...base.view.phase, offer: Option.some(offer) },
					seats: pointsOf(base.view, "B", points),
				},
			),
		)
	}

	const answerKind = (result: Option.Option<BotAttempt>) => {
		const chosen = Option.getOrThrow(result)

		if ("placement" in chosen || chosen.kind !== "respond-trade")
			throw new Error("Expected respond-trade")

		return chosen.response.kind
	}

	/** A city's worth but one grain, with lumber to spare, and a partner far from winning. */
	const near = {
		hand: cards({ ore: 3, grain: 1, lumber: 3 }),
		points: 2,
		affordable: true,
		current: { kind: "pending" } as const,
	}

	it("accepts a fair trade that brings its goal closer, for one card or for two", () => {
		const gets = cards({ grain: 1 })

		expect(answerKind(answering({ ...near, pays: cards({ lumber: 1 }), gets }))).toBe("accepted")
		expect(answerKind(answering({ ...near, pays: cards({ lumber: 2 }), gets }))).toBe("accepted")
	})

	it("declines a trade that does not help, and one that costs its goal as much as it brings", () => {
		const brick = { pays: cards({ lumber: 1 }), gets: cards({ brick: 1 }) }
		const ore = { pays: cards({ ore: 1 }), gets: cards({ grain: 1 }) }

		expect(answerKind(answering({ ...near, ...brick }))).toBe("declined")
		expect(answerKind(answering({ ...near, ...ore }))).toBe("declined")
	})

	it("declines a trade that costs two cards more than it brings", () => {
		const terms = { pays: cards({ lumber: 3 }), gets: cards({ grain: 1 }) }

		expect(answerKind(answering({ ...near, ...terms }))).toBe("declined")
	})

	it("declines an offer it cannot pay", () => {
		const terms = { pays: cards({ wool: 1 }), gets: cards({ grain: 1 }) }

		expect(answerKind(answering({ ...near, ...terms, affordable: false }))).toBe("declined")
	})

	it("declines a seat that shows as many points as the limit", () => {
		const fair = { ...near, pays: cards({ lumber: 1 }), gets: cards({ grain: 1 }) }

		expect(answerKind(answering({ ...fair, points: tradePointsLimit - 1 }))).toBe("accepted")
		expect(answerKind(answering({ ...fair, points: tradePointsLimit }))).toBe("declined")
	})

	it("says nothing once it has already answered an open offer", () => {
		const fair = { ...near, pays: cards({ lumber: 1 }), gets: cards({ grain: 1 }) }

		for (const current of [
			{ kind: "accepted" },
			{ kind: "declined" },
			{ kind: "countered", terms: { give: fair.gets, receive: fair.pays } },
		] as const satisfies ReadonlyArray<TradeResponse>)
			expect(answering({ ...fair, current })).toEqual(Option.none())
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
			// Reading the board is the slow part, and nothing in it follows from the hand.
			const reading = contextOf(holding(hand))

			for (let step = 0; step < 60; step++) {
				const { give, receive } = yield* Random.choice(swaps).pipe(Effect.orDie)
				const context = { ...reading, hand }

				if (!holds(hand, give) || !agrees({ context, partner: "B", give, receive })) continue
				const next = pipe(hand, minus(give), plus(receive))

				expect(worth(context)(next)).toBeGreaterThan(worth(context)(hand))
				// So no hand comes round again, however the offers are ordered.
				expect(seen).not.toContainEqual(next)
				seen.push(next)
				hand = next
				agreed++
			}
		})

		for (let seed = 1; seed <= 40; seed++) Effect.runSync(walk.pipe(Random.withSeed(seed)))
		expect(agreed).toBeGreaterThan(40)
	})

	const proposal = Option.some(tokenOf(actionsView({})))

	it("offers spare cards for the one its goal lacks, and the offer passes its own test", () => {
		const view = holding(near.hand, { proposal })
		const offer = act(view)

		// One grain is missing and three lumber are spare.
		if (offer.kind !== "propose-trade") throw new Error(`Expected an offer, not ${offer.kind}`)
		expect(offer.terms).toEqual({ give: cards({ lumber: 2 }), receive: cards({ grain: 1 }) })
		expect(
			Array.some(["B", "C"] as const, partner =>
				agrees({
					context: contextOf(view),
					partner,
					give: offer.terms.give,
					receive: offer.terms.receive,
				}),
			),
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
					const view = holding(plus(cards({ [b]: less }))(hand), { proposal })
					const offer = act(view)

					if (offer.kind !== "propose-trade") continue
					offered++
					const { give, receive } = offer.terms
					expect(holds(view.view.own.hand, give)).toBe(true)
					expect(
						Array.some(["B", "C"] as const, partner =>
							agrees({ context: contextOf(view), partner, give, receive }),
						),
					).toBe(true)
				}

		expect(offered).toBeGreaterThan(5)
	})

	it("gives one card where its port gives the bank two for one", () => {
		const port = Option.getOrThrow(
			Array.findFirst(
				board.ports,
				({ trade }) => trade.kind === "resource" && trade.resource === "lumber",
			),
		)

		const { vertices } = Option.getOrThrow(
			Array.findFirst(board.edges, ({ id }) => id === port.edge),
		)

		const view = holding(near.hand, { proposal })

		const buildings = [
			...view.view.buildings,
			{ vertex: vertices[0], seat: "A" as const, kind: "settlement" as const },
		]

		expect(act(withTurn(view, view.view.turn, { buildings }))).toMatchObject({
			kind: "propose-trade",
			terms: { give: cards({ lumber: 1 }), receive: cards({ grain: 1 }) },
		})
	})

	it("makes no offer with nothing to spare, or while its goal is far", () => {
		expect(act(holding(cards({ ore: 1, grain: 1 }), { proposal })).kind).toBe("end-turn")
		expect(act(holding(cards({ lumber: 3 }), { proposal })).kind).toBe("end-turn")
	})

	it("offers only when the view allows a proposal and at least one other seat can trade for the wanted card", () => {
		const view = holding(near.hand, { proposal })

		const proposed = (
			seats: PlayerView["seats"],
			offered: Option.Option<ReturnType<typeof tokenOf>> = proposal,
		) => act(withTurn(view, { ...turnOf(view), proposal: offered }, { seats })).kind

		expect(proposed(view.view.seats)).toBe("propose-trade")
		expect(proposed(view.view.seats, Option.none())).toBe("end-turn")

		// Still offers if one opponent is at the points limit while another is below it.
		const oneHigh = pointsOf(view.view, "B", tradePointsLimit)
		expect(proposed(oneHigh)).toBe("propose-trade")

		// Stops offering once every opponent is at the points limit.
		const allHigh = pointsOf({ ...view.view, seats: oneHigh }, "C", tradePointsLimit)
		expect(proposed(allHigh)).toBe("end-turn")

		// Stops offering once no opponent holds a card.
		const emptyOpponents = Array.map(view.view.seats, seat =>
			seat.id === "A" ? seat : { ...seat, handCount: 0 },
		)

		expect(proposed(emptyOpponents)).toBe("end-turn")

		// With no building on the board but its own, nobody produces anything.
		const buildings = Array.filter(view.view.buildings, ({ seat }) => seat === "A")
		expect(act({ ...view, view: { ...view.view, buildings } }).kind).not.toBe("propose-trade")
	})

	it("offers before it trades with the bank", () => {
		const hand = cards({ ore: 3, grain: 1, lumber: 5 })
		const maritime = allTrades(tokenOf(actionsView({})))

		expect(act(holding(hand, { proposal, maritime })).kind).toBe("propose-trade")
		expect(act(holding(hand, { maritime })).kind).toBe("maritime")
	})

	it("confirms the agreeable partner with the highest hand-worth gain, closes when all answered badly, and waits while pending", () => {
		const base = holding(near.hand)
		const expected = tokenOf(base)
		const { phase } = base.view

		if (phase.kind !== "actions") throw new Error("Expected actions")

		const offerTerms = { give: cards({ lumber: 2 }), receive: cards({ grain: 1 }) }
		const betterCounter = { give: cards({ lumber: 1 }), receive: cards({ grain: 1 }) }
		const badCounter = { give: cards({ ore: 1 }), receive: cards({ brick: 1 }) }

		const offeringView = (
			confirmations: ReadonlyArray<ConfirmTradeAttempt>,
			responses: TradeOffer["responses"],
			seats: PlayerView["seats"] = base.view.seats,
		) =>
			withTurn(
				base,
				{
					kind: "offering",
					confirmations,
					replace: Option.some(expected),
					close: { kind: "close-trade", expected },
				},
				{
					phase: {
						...phase,
						offer: Option.some({
							from: "A",
							terms: offerTerms,
							openedRevision: expected.revision,
							responses,
						}),
					},
					seats,
				},
			)

		const acceptB: ConfirmTradeAttempt = {
			kind: "confirm-trade",
			expected,
			partner: "B",
			terms: offerTerms,
		}

		const counterC: ConfirmTradeAttempt = {
			kind: "confirm-trade",
			expected,
			partner: "C",
			terms: betterCounter,
		}

		const badB: ConfirmTradeAttempt = {
			kind: "confirm-trade",
			expected,
			partner: "B",
			terms: badCounter,
		}

		// Prefers C's 1-lumber counter over B's 2-lumber acceptance (higher hand-worth gain).
		expect(
			act(
				offeringView(
					[acceptB, counterC],
					[
						{ seat: "B", response: { kind: "accepted" } },
						{ seat: "C", response: { kind: "countered", terms: betterCounter } },
					],
				),
			),
		).toEqual(counterC)

		// Skips a leader at the points limit and picks the other agreeable partner.
		expect(
			act(
				offeringView(
					[counterC, acceptB],
					[
						{ seat: "B", response: { kind: "accepted" } },
						{ seat: "C", response: { kind: "countered", terms: betterCounter } },
					],
					pointsOf(base.view, "C", tradePointsLimit),
				),
			),
		).toEqual(acceptB)

		// Waits while someone is still pending and no confirmation passes agrees.
		expect(
			run(
				offeringView(
					[badB],
					[
						{ seat: "B", response: { kind: "countered", terms: badCounter } },
						{ seat: "C", response: { kind: "pending" } },
					],
				),
			),
		).toEqual(Option.none())

		// Closes once everyone has answered and no confirmation passes agrees.
		expect(
			act(
				offeringView(
					[badB],
					[
						{ seat: "B", response: { kind: "countered", terms: badCounter } },
						{ seat: "C", response: { kind: "declined" } },
					],
				),
			),
		).toEqual({ kind: "close-trade", expected })
	})

	function turnOf(view: PlayingBotView) {
		// Every view here is seat A's actions.
		if (view.view.turn.kind !== "actions") throw new Error("Expected actions")

		return view.view.turn
	}
})

describe("idle seats", () => {
	it("waits on its own offer while seats are still pending", () => {
		const view = actionsView({})
		const expected = tokenOf(view)

		if (view.view.phase.kind !== "actions") throw new Error("Expected actions")

		expect(
			run(
				withTurn(
					view,
					{
						kind: "offering",
						confirmations: [],
						replace: Option.some(expected),
						close: { kind: "close-trade", expected },
					},
					{
						phase: {
							...view.view.phase,
							offer: Option.some({
								from: "A",
								terms: { give: { ...empty, lumber: 1 }, receive: { ...empty, grain: 1 } },
								openedRevision: expected.revision,
								responses: [
									{ seat: "B", response: { kind: "pending" } },
									{ seat: "C", response: { kind: "pending" } },
								],
							}),
						},
					},
				),
			),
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
