import { createBaseBoard, Resource, type VertexId } from "@settle/game-model"
import { Array, Effect, Option, Record, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "./deck-fixture"
import { standardDeck } from "./game"
import {
	attemptPlacement,
	createSetup,
	projectSetup,
	startGame,
	Game,
	PlayerView,
	GameRevision,
	CardVector,
	MaritimeAttempt,
	attemptTurn,
	type TurnAttempt,
	type TurnResult,
} from "./index"
import { actingView } from "./view-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

// Abort the test if a fixture has no candidate to select.
const first = <T>(items: readonly T[]): T => Option.getOrThrow(Array.head(items))

const endpoints = (port: (typeof board.ports)[number]) =>
	first(Array.filter(board.edges, edge => edge.id === port.edge)).vertices

const portVertices = Array.flatMap(board.ports, endpoints)

const accepted = (result: TurnResult) => {
	// A rejected fixture action must abort the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

const fixture = (endpoint: Option.Option<VertexId> = Option.none(), count: 3 | 4 = 3) => {
	let setup = createSetup({ board, seatCount: count, generation: 0 })

	for (;;) {
		const progress = projectSetup(setup).progress

		if (progress.kind === "complete") break

		const vertex =
			progress.kind === "settlement"
				? first(
						Array.filter(progress.legalVertices, vertex =>
							setup.placements.length === 0 && Option.isSome(endpoint)
								? vertex === endpoint.value
								: !portVertices.includes(vertex),
						),
					)
				: board.vertices[0]!.id

		const result = attemptPlacement({
			setup,
			attempt: {
				expected: progress.expected,
				seat: progress.seat,
				placement:
					progress.kind === "settlement"
						? { kind: "settlement", vertex }
						: { kind: "road", edge: first(progress.legalEdges) },
			},
		})

		// A rejected fixture action must abort the test.
		if (result.kind === "rejected") throw new Error(result.reason.kind)
		setup = result.setup
	}

	// Abort the fixture if completed setup cannot start a game.
	const game = startGame({ setup }).pipe(Result.getOrThrow, initializeFixtureDeck)

	return Game.make({
		...game,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: { kind: "after-roll", dice: [1, 1] }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
		seats: Array.map(game.seats, seat => ({
			...seat,
			hand: {
				lumber: seat.id === "A" ? 4 : 0,
				wool: seat.id === "A" ? 4 : 0,
				grain: seat.id === "A" ? 4 : 0,
				brick: seat.id === "A" ? 4 : 0,
				ore: seat.id === "A" ? 4 : 0,
			},
		})),
	})
}

const actions = (game: Game) => {
	const turn = actingView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "actions") throw new Error("Expected actions")

	return turn
}

const none = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

type Cards = Partial<typeof none>

const stack = (game: Game, give: Cards, receive: Cards): MaritimeAttempt => ({
	kind: "maritime",
	expected: { generation: game.generation, revision: game.revision, seat: "A" },
	terms: { give: { ...none, ...give }, receive: { ...none, ...receive } },
})

const trade = (
	game: Game,
	give: Resource = "lumber",
	receive: Resource = "ore",
	rate = 4,
): MaritimeAttempt => stack(game, { [give]: rate }, { [receive]: 1 })

const reject = (game: Game, attempt: TurnAttempt, reason: string) => {
	const before = Schema.encodeSync(Game)(game)
	expect(attemptTurn({ game, attempt })).toEqual({ kind: "rejected", reason: { kind: reason } })
	expect(Schema.encodeSync(Game)(game)).toEqual(before)
}

const funds = (game: Game, own: number, otherOre = 0) =>
	Game.make({
		...game,
		seats: Array.map(game.seats, seat => ({
			...seat,
			hand: {
				...seat.hand,
				lumber: seat.id === "A" ? own : 0,
				ore: seat.id === "B" ? otherOre : 0,
			},
		})),
	})

describe("maritime exchanges", () => {
	it("projects all 20 executable pairs for three and four seats and pays exactly once", () => {
		for (const count of [3, 4] as const) {
			const game = fixture(Option.none(), count)
			expect(actions(game).rates).toEqual({ lumber: 4, wool: 4, grain: 4, brick: 4, ore: 4 })
			expect(actions(game).maritime).toHaveLength(20)

			for (const attempt of actions(game).maritime) {
				const next = accepted(attemptTurn({ game, attempt }))
				const before = actingView(game)
				const after = actingView(next)
				expect(next.revision).toBe(game.revision + 1)
				expect(actingView(next).phase).toEqual(actingView(game).phase)
				expect(next.robber).toBe(game.robber)
				expect(next.roads).toEqual(game.roads)
				expect(next.buildings).toEqual(game.buildings)

				for (const resource of Resource.literals) {
					const delta = attempt.terms.receive[resource] - attempt.terms.give[resource]
					expect([-4, 0, 1]).toContain(delta)
					expect(next.seats[0]!.hand[resource]).toBe(game.seats[0]!.hand[resource] + delta)
					expect(after.bank[resource]).toBe(before.bank[resource] - delta)
				}

				expect(Array.map(after.seats, seat => seat.supply)).toEqual(
					Array.map(before.seats, seat => seat.supply),
				)
				expect(Schema.decodeSync(Game)(Schema.encodeSync(Game)(next))).toEqual(next)
				expect(Schema.decodeSync(PlayerView)(Schema.encodeSync(PlayerView)(after))).toEqual(after)
				expect(
					Schema.decodeSync(MaritimeAttempt)(Schema.encodeSync(MaritimeAttempt)(attempt)),
				).toEqual(attempt)
				reject(next, attempt, "stale-token")
			}
		}
	})
	it("derives each generic and specific port at either endpoint for settlements and cities", () => {
		for (const port of board.ports)
			for (const endpoint of endpoints(port))
				for (const kind of ["settlement", "city"] as const) {
					const base = fixture(Option.some(endpoint))

					const game = Game.make({
						...base,
						buildings: Array.map(base.buildings, building =>
							building.vertex === endpoint ? { ...building, kind } : building,
						),
					})

					for (const resource of Resource.literals) {
						const rate =
							port.trade.kind === "generic" ? 3 : port.trade.resource === resource ? 2 : 4

						expect(actions(game).rates[resource]).toBe(rate)
						const receive = first(Array.filter(Resource.literals, other => other !== resource))
						const exchange = trade(game, resource, receive, rate)

						const next = accepted(attemptTurn({ game, attempt: exchange }))

						expect(next.seats[0]!.hand[resource]).toBe(4 - rate)
					}

					const moved = Game.make({
						...game,
						robber: first(Array.filter(board.hexes, hex => hex.id !== game.robber)).id,
					})

					expect(actions(moved).rates).toEqual(actions(game).rates)

					const opponent = Game.make({
						...game,
						roads: Array.map(game.roads, road => ({
							...road,
							seat: road.seat === "A" ? "B" : road.seat === "B" ? "A" : road.seat,
						})),
						buildings: Array.map(game.buildings, building => ({
							...building,
							seat: building.seat === "A" ? "B" : building.seat === "B" ? "A" : building.seat,
						})),
					})

					expect(Record.values(actions(opponent).rates)).toEqual([4, 4, 4, 4, 4])
				}
	})
	it("acquires a new port by settlement purchase, keeps it through city upgrade and takes the best of multiple ports", () => {
		const generic = first(Array.filter(board.ports, port => port.trade.kind === "generic"))
		const base = fixture(Option.some(endpoints(generic)[0]))

		const port = first(
			Array.filter(
				board.ports,
				port =>
					port.trade.kind === "resource" &&
					Array.some(
						endpoints(port),
						vertex =>
							!Array.some(
								board.edges,
								edge =>
									edge.vertices.includes(vertex) &&
									Array.some(base.buildings, piece => edge.vertices.includes(piece.vertex)),
							),
					),
			),
		)

		const vertex = first(
			Array.filter(
				endpoints(port),
				vertex =>
					!Array.some(
						board.edges,
						edge =>
							edge.vertices.includes(vertex) &&
							Array.some(base.buildings, piece => edge.vertices.includes(piece.vertex)),
					),
			),
		)

		const edge = first(
			Array.filter(
				board.edges,
				edge =>
					edge.vertices.includes(vertex) && !Array.some(base.roads, road => road.edge === edge.id),
			),
		)

		const connected = Game.make({ ...base, roads: [...base.roads, { edge: edge.id, seat: "A" }] })

		const settlement = first(
			Array.filter(
				actions(connected).builds,
				attempt => attempt.target.kind === "settlement" && attempt.target.vertex === vertex,
			),
		)

		const acquired = accepted(attemptTurn({ game: connected, attempt: settlement }))

		// Abort the test when the fixture does not reach the required state.
		if (port.trade.kind !== "resource") throw new Error("Expected specific port")

		for (const resource of Resource.literals)
			expect(actions(acquired).rates[resource]).toBe(resource === port.trade.resource ? 2 : 3)

		const city = first(
			Array.filter(
				actions(acquired).builds,
				attempt => attempt.target.kind === "city" && attempt.target.vertex === vertex,
			),
		)

		const upgraded = accepted(attemptTurn({ game: acquired, attempt: city }))
		expect(actions(upgraded).rates).toEqual(actions(acquired).rates)
	})

	it("does not grant access for roads on port edges or nearby buildings", () => {
		const base = fixture()

		const game = Game.make({
			...base,
			roads: [
				...base.roads,
				...Array.map(
					Array.filter(
						board.ports,
						port => !Array.some(base.roads, road => road.edge === port.edge),
					),
					port => ({ edge: port.edge, seat: "A" as const }),
				),
			],
		})

		expect(Record.values(actions(game).rates)).toEqual([4, 4, 4, 4, 4])
	})
	it("rejects same resource, insufficient funds and bank zero atomically; bank one succeeds", () => {
		const base = fixture()
		reject(base, stack(base, { ore: 4 }, { ore: 1 }), "same-resource")
		const poor = funds(base, 3)
		reject(poor, trade(poor), "unaffordable")
		expect(Array.some(actions(poor).maritime, ({ terms }) => terms.give.lumber > 0)).toBe(false)
		const empty = funds(base, 4, 19)
		reject(empty, trade(empty), "bank-shortage")
		expect(Array.some(actions(empty).maritime, ({ terms }) => terms.receive.ore > 0)).toBe(false)
		const last = funds(base, 4, 18)
		expect(actingView(accepted(attemptTurn({ game: last, attempt: trade(last) }))).bank.ore).toBe(0)
	})
	it("stacks exchanges of several resources, each in full sets of its own rate", () => {
		const generic = first(Array.filter(board.ports, port => port.trade.kind === "generic"))
		const game = fixture(Option.some(endpoints(generic)[0]))
		expect(actions(game).rates).toEqual({ lumber: 3, wool: 3, grain: 3, brick: 3, ore: 3 })

		const next = accepted(
			attemptTurn({ game, attempt: stack(game, { brick: 3, ore: 3 }, { lumber: 2 }) }),
		)

		expect(next.seats[0]!.hand).toEqual({ lumber: 6, wool: 4, grain: 4, brick: 1, ore: 1 })
		expect(next.revision).toBe(game.revision + 1)

		const apart = stack(game, { brick: 3, ore: 3 }, { lumber: 1, wool: 1 })
		expect(accepted(attemptTurn({ game, attempt: apart })).seats[0]!.hand).toEqual({
			lumber: 5,
			wool: 5,
			grain: 4,
			brick: 1,
			ore: 1,
		})
	})
	it("rejects a stack the rates do not buy", () => {
		const generic = first(Array.filter(board.ports, port => port.trade.kind === "generic"))
		const game = fixture(Option.some(endpoints(generic)[0]))

		for (const [give, receive] of [
			// Six cards, but neither resource makes a full set.
			[{ brick: 2, ore: 4 }, { lumber: 2 }],
			[{ brick: 3, ore: 3 }, { lumber: 1 }],
			[{ brick: 3, ore: 3 }, { lumber: 3 }],
			[{ brick: 3 }, {}],
			[{}, {}],
		] satisfies ReadonlyArray<[Cards, Cards]>)
			reject(game, stack(game, give, receive), "invalid-trade")

		reject(game, stack(game, { brick: 3, ore: 3 }, { ore: 2 }), "same-resource")
		reject(game, stack(game, { brick: 6 }, { lumber: 2 }), "unaffordable")

		// One ore is left in the bank, and the stack asks for two.
		const scarce = funds(fixture(), 8, 18)
		reject(scarce, stack(scarce, { lumber: 8 }, { ore: 2 }), "bank-shortage")
	})
	it("rejects stale generation/revision, wrong actor and non-action phases", () => {
		const game = fixture()
		const attempt = trade(game)
		reject(game, { ...attempt, expected: { ...attempt.expected, generation: 1 } }, "stale-token")
		reject(
			game,
			{
				...attempt,
				expected: { ...attempt.expected, revision: GameRevision.make(game.revision + 1) },
			},
			"stale-token",
		)
		reject(game, { ...attempt, expected: { ...attempt.expected, seat: "B" } }, "wrong-seat")

		for (const progress of [
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: {
					seat: { expected: attempt.expected }.expected.seat,
					timing: { kind: "before-roll" },
					actionCardUsed: false,
				},
				activity: { kind: "roll-pending", request: { expected: attempt.expected } },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: { kind: "moving-robber", cause: "seven" },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: {
					kind: "discarding",
					window: { opened: game.revision, owing: ["A"] },
				},
			},
		] satisfies Game["progress"][]) {
			const other = Game.make({ ...game, progress })
			reject(other, trade(other), "wrong-phase")
		}

		const victim = first(Array.filter(game.buildings, piece => piece.seat === "B"))
		const robber = first(Array.filter(board.hexes, hex => hex.vertices.includes(victim.vertex))).id

		const fundedVictim = Game.make({
			...game,
			robber,
			seats: Array.map(game.seats, seat =>
				seat.id === "B" ? { ...seat, hand: { ...seat.hand, ore: 1 } } : seat,
			),
		})

		for (const progress of [
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: { kind: "choosing-victim", cause: "seven" },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: {
					kind: "theft-pending",
					request: { expected: attempt.expected, victim: "B", cardCount: 1 },
					cause: "seven",
				},
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: { kind: "theft-failed", victim: "B", cause: "seven" },
			},
		] satisfies Game["progress"][]) {
			const other = Game.make({ ...fundedVictim, progress })
			reject(other, trade(other), "wrong-phase")
		}

		const seven = Game.make({
			...game,
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
		})

		expect(attemptTurn({ game: seven, attempt: trade(seven) }).kind).toBe("accepted")
	})
	it("reserves end-turn capacity and does not weaken the exact card codec", () => {
		for (const remaining of [2, 1, 0]) {
			const game = Game.make({
				...fixture(),
				revision: GameRevision.make(Number.MAX_SAFE_INTEGER - remaining),
			})

			if (remaining === 2) {
				const next = accepted(attemptTurn({ game, attempt: trade(game) }))
				expect(accepted(attemptTurn({ game: next, attempt: actions(next).endTurn })).revision).toBe(
					Number.MAX_SAFE_INTEGER,
				)
			} else {
				reject(game, trade(game), "revision-exhausted")

				if (remaining === 1) expect(actions(game).maritime).toHaveLength(0)
			}
		}

		const cards = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }
		expect(Result.isFailure(Schema.decodeResult(CardVector)({ ...cards, extra: 1 }))).toBe(true)
		expect(Schema.decodeSync(CardVector)(Schema.encodeSync(CardVector)(cards))).toEqual(cards)
	})
})
