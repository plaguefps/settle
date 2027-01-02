import { createBaseBoard, EdgeId, HexId, Resource, VertexId } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "./deck-fixture"
import { standardDeck } from "./game"
import {
	attemptPlacement,
	createSetup,
	Game,
	GameRevision,
	PlayerView,
	projectSetup,
	Setup,
	startGame,
} from "./index"
import { actingView } from "./view-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

// Abort the test if a fixture has no candidate to select.
const first = <T>(items: readonly T[]): T => Option.getOrThrow(Array.head(items))

const complete = (seatCount: 3 | 4): Setup => {
	let setup = createSetup({ board, seatCount, generation: 7 })

	for (;;) {
		const progress = projectSetup(setup).progress

		if (progress.kind === "complete") return setup

		const placement =
			progress.kind === "settlement"
				? ({
						kind: "settlement",
						vertex: first(progress.legalVertices),
					} satisfies (typeof Setup.Type.placements)[number])
				: ({
						kind: "road",
						edge: first(progress.legalEdges),
					} satisfies (typeof Setup.Type.placements)[number])

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture action must abort the test.
		if (result.kind === "rejected") throw new Error(result.reason.kind)
		setup = result.setup
	}
}

const setup = complete(3)

// Abort the fixture if completed setup cannot start a game.
const game = startGame({ setup }).pipe(Result.getOrThrow, initializeFixtureDeck)

const decode = Schema.decodeUnknownResult(Game)

const roundTrip = (snapshot: Game) => {
	const encoded = Schema.encodeSync(Game)(snapshot)
	expect(Schema.decodeSync(Game)(encoded)).toEqual(snapshot)
}

const reject = <T>(snapshot: T) => expect(Result.isFailure(decode(snapshot))).toBe(true)

const handForA = <T>(hand: T) => ({
	...game,
	seats: Array.map(game.seats, seat => (seat.id === "A" ? { ...seat, hand } : seat)),
})

const a = first(game.seats)

const building = first(game.buildings)

const road = first(game.roads)

const withExtraBuildings = (kind: "settlement" | "city", count: number): Game => {
	let snapshot = game

	while (Array.filter(snapshot.buildings, piece => piece.seat === "A").length < count) {
		const vertex = first(
			Array.filter(
				board.vertices,
				vertex =>
					!Array.some(snapshot.buildings, piece => piece.vertex === vertex.id) &&
					!Array.some(
						board.edges,
						edge =>
							edge.vertices.includes(vertex.id) &&
							Array.some(snapshot.buildings, piece => edge.vertices.includes(piece.vertex)),
					),
			),
		)

		const edge = first(
			Array.filter(
				board.edges,
				edge =>
					edge.vertices.includes(vertex.id) &&
					!Array.some(snapshot.roads, piece => piece.edge === edge.id),
			),
		)

		snapshot = Game.make({
			...snapshot,
			buildings: [...snapshot.buildings, { vertex: vertex.id, seat: "A", kind }],
			roads: [...snapshot.roads, { edge: edge.id, seat: "A" }],
		})
	}

	return snapshot
}

describe("normal-game setup handoff", () => {
	for (const seatCount of [3, 4] satisfies readonly (3 | 4)[]) {
		it(`transfers the completed ${seatCount}-seat projection exactly at revision zero`, () => {
			const finished = complete(seatCount)
			const before = Schema.encodeSync(Setup)(finished)
			const view = projectSetup(finished)
			// Abort the fixture if completed setup cannot start a game.
			const started = startGame({ setup: finished }).pipe(Result.getOrThrow, initializeFixtureDeck)
			expect(started.board).toEqual(finished.board)
			expect(started.generation).toBe(finished.generation)
			expect(started.seatCount).toBe(seatCount)
			expect(started.revision).toBe(1)
			expect(actingView(started).phase).toEqual({ kind: "awaiting-roll", seat: "A" })
			expect(started.seats).toEqual(
				Array.map(view.seats, seat => ({
					id: seat.id,
					hand: seat.hand,
					development: { ready: [], new: [], played: [] },
				})),
			)
			expect(started.roads).toEqual(view.roads)
			expect(started.buildings).toEqual(
				Array.map(view.settlements, piece => ({ ...piece, kind: "settlement" })),
			)

			for (const seat of started.seats) {
				expect(Array.filter(started.buildings, piece => piece.seat === seat.id)).toHaveLength(2)
				expect(15 - Array.filter(started.roads, piece => piece.seat === seat.id).length).toBe(13)
				expect(
					5 -
						Array.filter(
							started.buildings,
							piece => piece.seat === seat.id && piece.kind === "settlement",
						).length,
				).toBe(3)
				expect(
					4 -
						Array.filter(
							started.buildings,
							piece => piece.seat === seat.id && piece.kind === "city",
						).length,
				).toBe(4)
			}

			for (const resource of Resource.literals) {
				const bank = 19 - Array.reduce(started.seats, 0, (sum, seat) => sum + seat.hand[resource])
				expect(bank).toBe(
					19 - Array.reduce(view.seats, 0, (sum, seat) => sum + seat.hand[resource]),
				)
				expect(bank).toBeGreaterThanOrEqual(0)
			}

			expect(finished).toEqual(before)
			expect(started).not.toHaveProperty("placements")
			roundTrip(started)
		})
	}

	it("rejects every incomplete accepted prefix without mutation", () => {
		for (let step = 0; step < setup.placements.length; step++) {
			const prefix = Setup.make({ ...setup, placements: setup.placements.slice(0, step) })
			const before = Schema.encodeSync(Setup)(prefix)
			expect(
				Result.match(startGame({ setup: prefix }), {
					onSuccess: () => "unexpected success",
					onFailure: reason => reason.kind,
				}),
			).toBe("incomplete-setup")
			expect(prefix).toEqual(before)
		}
	})
})

describe("validated normal-game snapshots", () => {
	it("round-trips every phase, cities, empty hands and a resource shortage", () => {
		for (const progress of [
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "B", timing: { kind: "before-roll" }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "C", timing: { kind: "before-roll" }, actionCardUsed: false },
				activity: {
					kind: "roll-pending",
					request: {
						expected: { generation: game.generation, revision: game.revision, seat: "C" },
					},
				},
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [6, 6] }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "B", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: { kind: "moving-robber", cause: "seven" },
			},
		] satisfies readonly Game["progress"][])
			roundTrip(Game.make({ ...game, progress }))
		roundTrip(
			Game.make({
				...game,
				buildings: Array.map(game.buildings, piece =>
					piece === building ? { ...piece, kind: "city" } : piece,
				),
				seats: Array.map(game.seats, seat => ({
					...seat,
					hand: { lumber: seat.id === "A" ? 19 : 0, wool: 0, grain: 0, brick: 0, ore: 0 },
				})),
			}),
		)
	})
	it("accepts a road component without an owned building", () => {
		const isolated = first(
			Array.filter(
				board.edges,
				edge =>
					!Array.some(game.roads, piece => piece.edge === edge.id) &&
					!Array.some(game.buildings, piece => edge.vertices.includes(piece.vertex)),
			),
		)

		roundTrip(Game.make({ ...game, roads: [...game.roads, { edge: isolated.id, seat: "A" }] }))
	})

	for (const count of [-1, 0.5, 20, Number.MAX_SAFE_INTEGER + 1]) {
		it(`rejects hand count ${count}`, () => reject(handForA({ ...a.hand, lumber: count })))
	}

	it("rejects aggregate resources above nineteen", () =>
		reject({
			...game,
			seats: Array.map(game.seats, seat => ({ ...seat, hand: { ...seat.hand, lumber: 7 } })),
		}))
	it("rejects missing and extra resource keys", () => {
		reject(handForA({ wool: 0, grain: 0, brick: 0, ore: 0 }))
		reject(handForA({ ...a.hand, gold: 1 }))
	})
	it("rejects missing, extra, repeated and unordered seats", () => {
		reject({ ...game, seats: game.seats.slice(1) })
		reject({ ...game, seats: [...game.seats, { ...a, id: "D" }] })
		reject({ ...game, seats: Array.map(game.seats, () => a) })
		reject({ ...game, seats: Array.reverse(game.seats) })
	})
	it("rejects inactive owners and phase seats", () => {
		reject({ ...game, buildings: Array.map(game.buildings, piece => ({ ...piece, seat: "D" })) })
		reject({ ...game, roads: Array.map(game.roads, piece => ({ ...piece, seat: "D" })) })
		reject({
			...game,
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "D", timing: { kind: "before-roll" }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
		})
		reject({
			...game,
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "unknown", timing: { kind: "before-roll" }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
		})
	})
	it("rejects IDs absent from this board and duplicate occupancy", () => {
		reject({
			...game,
			buildings: [...game.buildings.slice(1), { ...building, vertex: VertexId.make("unknown") }],
		})
		reject({ ...game, roads: [...game.roads.slice(1), { ...road, edge: EdgeId.make("unknown") }] })
		reject({ ...game, buildings: [...game.buildings, building] })
		reject({ ...game, roads: [...game.roads, road] })
	})
	it("rejects adjacent buildings and buildings without an owned road", () => {
		const edge = first(Array.filter(board.edges, edge => edge.vertices.includes(building.vertex)))
		const neighbor = first(Array.filter(edge.vertices, vertex => vertex !== building.vertex))

		const connectedRoads = Array.some(game.roads, piece => piece.edge === edge.id)
			? game.roads
			: [...game.roads, { edge: edge.id, seat: building.seat }]

		reject({
			...game,
			roads: connectedRoads,
			buildings: [...game.buildings, { ...building, vertex: neighbor }],
		})

		const replacement = first(
			Array.filter(
				board.edges,
				candidate =>
					!candidate.vertices.includes(building.vertex) &&
					!Array.some(game.roads, piece => piece.edge === candidate.id),
			),
		)

		reject({
			...game,
			roads: Array.map(game.roads, piece =>
				piece.seat === building.seat &&
				Array.some(
					board.edges,
					candidate => candidate.id === piece.edge && candidate.vertices.includes(building.vertex),
				)
					? { ...piece, edge: replacement.id }
					: piece,
			),
		})
	})
	it("rejects fewer than two buildings or roads per seat", () => {
		reject({ ...game, buildings: game.buildings.slice(1) })
		reject({ ...game, roads: game.roads.slice(1) })
	})
	it("accepts exhausted supplies and rejects one piece beyond each limit", () => {
		const fiveSettlements = withExtraBuildings("settlement", 5)
		roundTrip(fiveSettlements)

		const sixth = first(
			Array.filter(
				board.vertices,
				vertex =>
					!Array.some(fiveSettlements.buildings, piece => piece.vertex === vertex.id) &&
					!Array.some(
						board.edges,
						edge =>
							edge.vertices.includes(vertex.id) &&
							Array.some(fiveSettlements.buildings, piece => edge.vertices.includes(piece.vertex)),
					),
			),
		)

		const adjoining = first(
			Array.filter(
				board.edges,
				edge =>
					edge.vertices.includes(sixth.id) &&
					!Array.some(fiveSettlements.roads, piece => piece.edge === edge.id),
			),
		)

		reject({
			...fiveSettlements,
			buildings: [
				...fiveSettlements.buildings,
				{ vertex: sixth.id, seat: "A", kind: "settlement" },
			],
			roads: [...fiveSettlements.roads, { edge: adjoining.id, seat: "A" }],
		})
		const fiveBuildings = withExtraBuildings("city", 5)

		const fourCities = Game.make({
			...fiveBuildings,
			buildings: Array.map(fiveBuildings.buildings, (piece, index) =>
				piece.seat === "A" && index !== 0 ? { ...piece, kind: "city" } : piece,
			),
		})

		roundTrip(fourCities)
		reject({
			...fourCities,
			buildings: Array.map(fourCities.buildings, piece =>
				piece.seat === "A" ? { ...piece, kind: "city" } : piece,
			),
		})

		const extras = Array.map(
			Array.filter(
				board.edges,
				edge => !Array.some(game.roads, piece => piece.edge === edge.id),
			).slice(0, 14),
			edge => ({ edge: edge.id, seat: "A" }) satisfies Game["roads"][number],
		)

		roundTrip(
			Game.make({
				...game,
				awards: { longestRoad: Option.some("A"), largestArmy: Option.none() },
				roads: [...game.roads, ...extras.slice(0, 13)],
			}),
		)
		reject({ ...game, roads: [...game.roads, ...extras] })
	})
	it("rejects pending tokens with mismatched generation, revision or inactive seat", () => {
		for (const expected of [
			{ generation: 8, revision: 0, seat: "A" },
			{ generation: 7, revision: 0, seat: "A" },
			{ generation: 7, revision: 0, seat: "D" },
		])
			reject({
				...game,
				progress: {
					kind: "running",
					remaining: standardDeck(),
					turn: {
						seat: { expected }.expected.seat,
						timing: { kind: "before-roll" },
						actionCardUsed: false,
					},
					activity: { kind: "roll-pending", request: { expected } },
				},
			})
	})
	it("rejects dice inconsistent with the phase and dice outside d6", () => {
		for (const progress of [
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [1, 1] }, actionCardUsed: false },
				activity: { kind: "moving-robber", cause: "seven" },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [0, 3] }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [1.5, 3] }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [1, 8] }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [1] }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
		])
			reject({ ...game, progress })
	})
	it("rejects negative, fractional and unsafe revision or generation values", () => {
		for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
			reject({ ...game, revision: value })
			reject({ ...game, generation: value })
		}

		roundTrip(
			Game.make({
				...game,
				revision: GameRevision.make(Number.MAX_SAFE_INTEGER),
				generation: Number.MAX_SAFE_INTEGER,
			}),
		)
	})
	it("make enforces semantic validation as well as decoding", () => {
		expect(() => Game.make({ ...game, roads: [...game.roads, road] })).toThrow()
		expect(() =>
			Game.make({
				...game,
				progress: {
					kind: "running",
					remaining: standardDeck(),
					turn: { seat: "D", timing: { kind: "before-roll" }, actionCardUsed: false },
					activity: { kind: "ready", offer: Option.none() },
				},
			}),
		).toThrow()
	})
})

describe("live robber snapshots", () => {
	for (const count of [3, 4] as const) {
		it(`initializes and round-trips live location from real ${count}-seat handoff`, () => {
			const initial = startGame({ setup: complete(count) }).pipe(
				// Abort the fixture if completed setup cannot start a game.
				Result.getOrThrow,
				initializeFixtureDeck,
			)

			expect(initial.robber).toBe(initial.board.robber)
			const moved = Game.make({ ...initial, robber: first(initial.board.hexes).id })
			expect(moved.board).toEqual(initial.board)
			expect(moved.board.robber).toBe(initial.robber)
			roundTrip(moved)
			const view = actingView(moved)
			expect(view.robber).toBe(moved.robber)
			expect(Schema.decodeSync(PlayerView)(Schema.encodeSync(PlayerView)(view))).toEqual(view)
		})
	}

	it("requires a known live hex on make and unknown decode", () => {
		const robber = HexId.make("h:99:99")
		expect(() => Game.make({ ...game, robber })).toThrow()
		reject({ ...game, robber })
		const { robber: omitted, ...missing } = game
		expect(omitted).toBe(board.robber)
		reject(missing)
		const { robber: projected, ...missingView } = actingView(game)

		expect(projected).toBe(game.robber)
		expect(Result.isFailure(Schema.decodeUnknownResult(PlayerView)(missingView))).toBe(true)
	})
})
