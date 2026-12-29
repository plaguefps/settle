import { EdgeId, VertexId, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { createInitializedFixtureGame } from "./deck-fixture"
import { standardDeck } from "./game"
import {
	Game,
	GameRevision,
	SetupGeneration,
	SeatId,
	TurnResult,
	attemptTurn,
	projectFor,
	resolveRoll,
	failRoll,
	resolveTheft,
	failTheft,
	TheftIndex,
	standardRules,
} from "./index"
import { actingView } from "./view-fixture"

const board = await Effect.runPromise(
	createBaseBoard({
		seed: 2025,
	}),
)

// Abort the test if a fixture has no candidate to select.
const first = <T>(items: readonly T[]) => Option.getOrThrow(Array.head(items))

const edgeAt = (id: EdgeId) => first(Array.filter(board.edges, edge => edge.id === id))

const accepted = (result: TurnResult) => {
	// A rejected fixture action must abort the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

const path = (length: number, excluded: readonly EdgeId[] = []): readonly EdgeId[] => {
	const walk = (
		vertex: VertexId,
		visited: readonly VertexId[],
		edges: readonly EdgeId[],
	): Option.Option<readonly EdgeId[]> => {
		if (edges.length === length) return Option.some(edges)

		for (const edge of board.edges) {
			if (
				excluded.includes(edge.id) ||
				Array.some(edge.vertices, vertex =>
					Array.some(excluded, id => edgeAt(id).vertices.includes(vertex)),
				) ||
				!Array.contains(edge.vertices, vertex)
			)
				continue
			const next = edge.vertices[0] === vertex ? edge.vertices[1] : edge.vertices[0]

			if (visited.includes(next)) continue
			const found = walk(next, [...visited, next], [...edges, edge.id])

			if (Option.isSome(found)) return found
		}

		return Option.none()
	}

	for (const vertex of board.vertices) {
		const found = walk(vertex.id, [vertex.id], [])

		if (Option.isSome(found)) return found.value
	}

	// Abort the test when the fixture does not reach the required state.
	throw new Error("No path")
}

type FixtureDefaults = {
	holder: Option.Option<SeatId>
	buildings: Game["buildings"]
	count: 3 | 4
	reserved: readonly EdgeId[]
	aBuildings: number
}

const fixtureDefaults: FixtureDefaults = {
	holder: Option.none(),
	buildings: [],
	count: 3,
	reserved: [],
	aBuildings: 2,
}

type RoadNetwork = {
	readonly seat: SeatId
	readonly edges: readonly EdgeId[]
}

type FixtureOptions = {
	readonly networks: readonly RoadNetwork[]
} & Partial<typeof fixtureDefaults>

type FixtureRoad = {
	edge: EdgeId
	seat: SeatId
}

const fixture = (options: FixtureOptions): Game => {
	const { networks, holder, buildings, count, reserved, aBuildings } = {
		...fixtureDefaults,
		...options,
	}

	const roads: FixtureRoad[] = Array.flatMap(networks, network =>
		Array.map(network.edges, edge => ({
			edge,
			seat: network.seat,
		})),
	)

	const occupied = [...buildings]

	const networkVertices: VertexId[] = []

	for (const network of networks) {
		for (const id of network.edges) networkVertices.push(...edgeAt(id).vertices)
	}

	for (const id of reserved) networkVertices.push(...edgeAt(id).vertices)

	for (const building of buildings) {
		if (
			!Array.some(
				roads,
				road => road.seat === building.seat && edgeAt(road.edge).vertices.includes(building.vertex),
			)
		) {
			const edge = first(
				Array.filter(
					board.edges,
					edge =>
						edge.vertices.includes(building.vertex) &&
						!Array.some(roads, road => road.edge === edge.id),
				),
			)

			roads.push({
				edge: edge.id,
				seat: building.seat,
			})
		}
	}

	for (const seat of SeatId.literals.slice(0, count)) {
		while (
			Array.filter(occupied, building => building.seat === seat).length <
			(seat === "A" ? aBuildings : 2)
		) {
			const vertex = first(
				Array.filter(
					board.vertices,
					vertex =>
						!networkVertices.includes(vertex.id) &&
						!Array.some(
							occupied,
							building =>
								building.vertex === vertex.id ||
								Array.some(
									board.edges,
									edge =>
										edge.vertices.includes(vertex.id) && edge.vertices.includes(building.vertex),
								),
						) &&
						!Array.some(
							roads,
							road => road.seat !== seat && edgeAt(road.edge).vertices.includes(vertex.id),
						) &&
						Array.some(
							board.edges,
							edge =>
								edge.vertices.includes(vertex.id) &&
								!Array.some(edge.vertices, endpoint => networkVertices.includes(endpoint)) &&
								!Array.some(roads, road => road.edge === edge.id),
						),
				),
			)

			const edge = first(
				Array.filter(
					board.edges,
					edge =>
						edge.vertices.includes(vertex.id) &&
						!Array.some(edge.vertices, endpoint => networkVertices.includes(endpoint)) &&
						!Array.some(roads, road => road.edge === edge.id),
				),
			)

			occupied.push({
				vertex: vertex.id,
				seat,
				kind: "settlement",
			})
			roads.push({
				edge: edge.id,
				seat,
			})
		}
	}

	for (const seat of SeatId.literals.slice(0, count)) {
		while (Array.filter(roads, road => road.seat === seat).length < 2) {
			const edge = first(
				Array.filter(
					board.edges,
					edge =>
						!Array.some(edge.vertices, vertex => networkVertices.includes(vertex)) &&
						!Array.some(roads, road => road.edge === edge.id),
				),
			)

			roads.push({
				edge: edge.id,
				seat,
			})
		}
	}

	const initialized = createInitializedFixtureGame({
		board,
		seatCount: count,
		generation: SetupGeneration.make(0),
	})

	// Abort the test when the fixture does not reach the required state.
	if (initialized.progress.kind !== "running") throw new Error("Expected initialized fixture")

	return Game.make({
		rules: standardRules,
		board,
		robber: board.robber,
		generation: SetupGeneration.make(0),
		revision: GameRevision.make(0),
		seatCount: count,
		awards: {
			largestArmy: Option.none(),
			longestRoad: holder,
		},
		roads,
		buildings: occupied,
		seats: Array.map(SeatId.literals.slice(0, count), id => ({
			id,
			development: { ready: [], new: [], played: [] },
			hand: {
				lumber: id === "A" ? 10 : 0,
				brick: id === "A" ? 10 : 0,
				grain: id === "A" ? 10 : 0,
				wool: id === "A" ? 10 : 0,
				ore: id === "A" ? 10 : 0,
			},
		})),
		progress: {
			kind: "running",
			remaining: initialized.progress.remaining,
			turn: { seat: "A", timing: { kind: "after-roll", dice: [1, 1] }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
	})
}

const summary = (game: Game, seat: SeatId = "A") =>
	first(Array.filter(actingView(game).seats, item => item.id === seat))

const roundTrip = (game: Game) =>
	expect(Schema.decodeSync(Game)(Schema.encodeSync(Game)(game))).toEqual(game)

const buildRoad = (game: Game, edge: EdgeId) =>
	accepted(
		attemptTurn({
			game,
			attempt: {
				kind: "build",
				expected: {
					generation: game.generation,
					revision: game.revision,
					seat: "A",
				},
				target: {
					kind: "road",
					edge,
				},
			},
		}),
	)

describe("derived roads and scores", () => {
	for (const count of [3, 4] satisfies readonly (3 | 4)[]) {
		it(`measures disconnected short roads and building points with ${count} seats`, () => {
			const game = fixture({
				networks: [],
				count,
			})

			expect(summary(game).roadLength).toBe(1)
			expect(summary(game).points).toBe(2)
			expect(summary(game).longestRoad).toBe(false)
			roundTrip(game)
		})
	}

	it("measures paths at every length without counting disconnected pieces", () => {
		for (let length = 2; length <= 10; length++) {
			const game = fixture({
				networks: [
					{
						seat: "A",
						edges: path(length),
					},
				],
				holder: length >= 5 ? Option.some("A") : Option.none(),
			})

			expect(summary(game).roadLength).toBe(length)
			expect(summary(game).points).toBe(length >= 5 ? 4 : 2)
			roundTrip(game)
		}
	})
	it("chooses two arms of a fork", () => {
		const vertex = first(Array.filter(board.vertices, vertex => vertex.edges.length === 3))

		const game = fixture({
			networks: [
				{
					seat: "A",
					edges: vertex.edges,
				},
			],
		})

		expect(summary(game).roadLength).toBe(2)
	})
	it("allows a repeated vertex in a loop with a tail", () => {
		const hex = first(board.hexes)

		const tail = first(
			Array.filter(
				board.edges,
				edge =>
					!hex.edges.includes(edge.id) &&
					Array.some(edge.vertices, vertex => hex.vertices.includes(vertex)),
			),
		)

		const game = fixture({
			networks: [
				{
					seat: "A",
					edges: [...hex.edges, tail.id],
				},
			],
			holder: Option.some("A"),
		})

		expect(summary(game).roadLength).toBe(7)
		roundTrip(game)
	})

	for (const kind of [
		"settlement",
		"city",
	] satisfies readonly Game["buildings"][number]["kind"][]) {
		it(`stops at an opponent ${kind} but permits it as an endpoint`, () => {
			const edges = path(4)

			const middle = first(
				Array.filter(edgeAt(first(edges.slice(1))).vertices, vertex =>
					edgeAt(first(edges.slice(2))).vertices.includes(vertex),
				),
			)

			const game = fixture({
				networks: [
					{
						seat: "A",
						edges,
					},
				],
				buildings: [
					{
						seat: "B",
						kind,
						vertex: middle,
					},
				],
			})

			expect(summary(game).roadLength).toBe(2)

			const own = fixture({
				networks: [
					{
						seat: "A",
						edges,
					},
				],
				buildings: [
					{
						seat: "A",
						kind,
						vertex: middle,
					},
				],
			})

			expect(summary(own).roadLength).toBe(4)
		})
	}

	it("acquires at five atomically and rejects a stale holder", () => {
		const edges = path(5)

		const game = fixture({
			networks: [
				{
					seat: "A",
					edges: edges.slice(0, 4),
				},
			],
		})

		const next = buildRoad(game, first(edges.slice(4)))
		expect(next.revision).toBe(game.revision + 1)
		expect(next.awards.longestRoad).toEqual(Option.some("A"))
		expect(summary(next).points).toBe(4)
		roundTrip(next)
		expect(() =>
			Game.make({
				...next,
				awards: {
					largestArmy: Option.none(),
					longestRoad: Option.none(),
				},
			}),
		).toThrow()
		expect(() =>
			Game.make({
				...next,
				awards: {
					largestArmy: Option.none(),
					longestRoad: Option.some("D"),
				},
			}),
		).toThrow()
	})
	it("retains an incumbent tie and transfers to a unique higher road", () => {
		const a = path(6)
		const b = path(5, a)

		const base = fixture({
			networks: [
				{
					seat: "A",
					edges: a.slice(0, 4),
				},
				{
					seat: "B",
					edges: b,
				},
			],
			reserved: a,
			holder: Option.some("B"),
		})

		const tied = buildRoad(base, first(a.slice(4)))
		expect(tied.awards.longestRoad).toEqual(Option.some("B"))
		expect(buildRoad(tied, first(a.slice(5))).awards.longestRoad).toEqual(Option.some("A"))
	})
})

const cities = (game: Game) =>
	Game.make({
		...game,
		buildings: Array.map(game.buildings, building =>
			building.seat === "A"
				? {
						...building,
						kind: "city",
					}
				: building,
		),
	})

describe("own-turn victory and terminal freeze", () => {
	it("wins from an award in the same revision and freezes attempts and entropy at the limit", () => {
		const edges = path(5)

		const base = cities(
			fixture({
				networks: [
					{
						seat: "A",
						edges: edges.slice(0, 4),
					},
				],
				reserved: edges,
				aBuildings: 4,
			}),
		)

		expect(summary(base).points).toBe(8)
		const winning = buildRoad(base, first(edges.slice(4)))
		expect(winning.revision).toBe(base.revision + 1)
		expect(winning.progress).toEqual({
			kind: "finished",
			remaining: standardDeck(),
			winner: "A",
			turn: base.progress.turn,
		})
		expect(actingView(winning).phase).toEqual({
			kind: "terminal",
			winner: "A",
		})
		expect(summary(winning).points).toBe(10)

		const game = Game.make({
			...winning,
			revision: GameRevision.make(Number.MAX_SAFE_INTEGER),
		})

		roundTrip(game)
		expect(actingView(game).phase).toEqual({ kind: "terminal", winner: "A" })
		expect(actingView(game).turn).toEqual({ kind: "none" })

		const turn = actingView(base).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		const expected = {
			generation: game.generation,
			revision: game.revision,
			seat: "A",
		} satisfies typeof turn.endTurn.expected

		const terms = {
			give: {
				lumber: 1,
				brick: 0,
				grain: 0,
				wool: 0,
				ore: 0,
			},
			receive: {
				lumber: 0,
				brick: 1,
				grain: 0,
				wool: 0,
				ore: 0,
			},
		}

		const before = Schema.encodeSync(Game)(game)

		for (const attempt of [
			{
				kind: "roll",
				expected,
			},
			{
				...turn.endTurn,
				expected,
			},
			{
				kind: "build",
				expected,
				target: {
					kind: "road",
					edge: first(edges),
				},
			},
			{
				kind: "maritime",
				expected,
				terms,
			},
			{
				kind: "propose-trade",
				expected,
				terms,
			},
			{
				kind: "respond-trade",
				expected,
				response: { kind: "accepted" },
			},
			{
				kind: "confirm-trade",
				expected,
				partner: "B",
				terms,
			},
			{
				kind: "close-trade",
				expected,
			},
			{
				kind: "discard",
				expected,
				cards: terms.give,
			},
			{
				kind: "move-robber",
				expected,
				target: {
					kind: "hex",
					hex: board.robber,
				},
			},
			{
				kind: "choose-victim",
				expected,
				victim: "B",
			},
			{
				kind: "retry-theft",
				expected,
			},
		] satisfies readonly import("./index").TurnAttempt[]) {
			expect(
				attemptTurn({
					game,
					attempt,
				}).kind,
			).toBe("rejected")
		}

		const request = {
			expected,
		}

		const theft = {
			expected,
			victim: "B",
			cardCount: 1,
		} satisfies import("./index").TheftRequest

		expect(
			resolveRoll({
				game,
				request,
				dice: [1, 1],
			}).kind,
		).toBe("rejected")
		expect(
			failRoll({
				game,
				request,
			}).kind,
		).toBe("rejected")
		expect(
			resolveTheft({
				game,
				request: theft,
				cardIndex: TheftIndex.make(0),
			}).kind,
		).toBe("rejected")
		expect(
			failTheft({
				game,
				request: theft,
			}).kind,
		).toBe("rejected")
		expect(Schema.encodeSync(Game)(game)).toEqual(before)
		expect(() =>
			Game.make({
				...game,
				progress: {
					kind: "finished",
					remaining: standardDeck(),
					winner: "B",
					turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
				},
			}),
		).toThrow()
	})
	it("wins by upgrading a settlement and returns that piece to supply", () => {
		const base = cities(
			fixture({
				networks: [
					{
						seat: "A",
						edges: path(5),
					},
				],
				holder: Option.some("A"),
				aBuildings: 4,
			}),
		)

		const vertex = first(Array.filter(base.buildings, building => building.seat === "A")).vertex

		const game = Game.make({
			...base,
			buildings: Array.map(base.buildings, building =>
				building.vertex === vertex
					? {
							...building,
							kind: "settlement",
						}
					: building,
			),
		})

		expect(summary(game).points).toBe(9)

		const next = accepted(
			attemptTurn({
				game,
				attempt: {
					kind: "build",
					expected: {
						generation: game.generation,
						revision: game.revision,
						seat: "A",
					},
					target: {
						kind: "city",
						vertex,
					},
				},
			}),
		)

		expect(actingView(next).phase).toEqual({
			kind: "terminal",
			winner: "A",
		})
		expect(summary(next).supply.settlements).toBe(summary(game).supply.settlements + 1)
	})
	it("allows ten off turn and wins on turn entry before rolling at the revision limit", () => {
		const base = cities(
			fixture({
				networks: [
					{
						seat: "A",
						edges: path(5),
					},
				],
				holder: Option.some("A"),
				aBuildings: 4,
			}),
		)

		const game = Game.make({
			...base,
			revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 1),
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "C", timing: { kind: "after-roll", dice: [1, 1] }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
		})

		const turn = actingView(game).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		const next = accepted(
			attemptTurn({
				game,
				attempt: turn.endTurn,
			}),
		)

		expect(actingView(next).phase).toEqual({
			kind: "terminal",
			winner: "A",
		})
		expect(next.revision).toBe(Number.MAX_SAFE_INTEGER)
		roundTrip(next)
	})
})

it("a settlement cut leaves tied challengers unheld, then a road reacquires the award", () => {
	const b = path(8)
	const c = path(5, b)
	const d = path(5, [...b, ...c])

	const vertex = first(
		Array.filter(edgeAt(first(b.slice(3))).vertices, vertex =>
			edgeAt(first(b.slice(4))).vertices.includes(vertex),
		),
	)

	const branch = first(
		Array.filter(
			board.edges,
			edge => edge.vertices.includes(vertex) && ![...b, ...c, ...d].includes(edge.id),
		),
	)

	const game = fixture({
		count: 4,
		networks: [
			{
				seat: "A",
				edges: [branch.id],
			},
			{
				seat: "B",
				edges: b,
			},
			{
				seat: "C",
				edges: c,
			},
			{
				seat: "D",
				edges: d,
			},
		],
		holder: Option.some("B"),
		reserved: b,
	})

	const cut = accepted(
		attemptTurn({
			game,
			attempt: {
				kind: "build",
				expected: {
					generation: game.generation,
					revision: game.revision,
					seat: "A",
				},
				target: {
					kind: "settlement",
					vertex,
				},
			},
		}),
	)

	expect(summary(cut, "B").roadLength).toBe(4)
	expect(cut.awards.longestRoad).toEqual(Option.none())
	roundTrip(cut)

	const actions = Game.make({
		...cut,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [1, 1] }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
		seats: Array.map(cut.seats, seat => ({
			...seat,
			hand: {
				...seat.hand,
				lumber: seat.id === "C" ? 1 : 0,
				brick: seat.id === "C" ? 1 : 0,
			},
		})),
	})

	const turn = actingView(actions).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "actions") throw new Error("Expected actions")

	const attempt = first(
		Array.filter(
			turn.builds,
			attempt =>
				attempt.target.kind === "road" &&
				summary(
					accepted(
						attemptTurn({
							game: actions,
							attempt,
						}),
					),
					"C",
				).roadLength === 6,
		),
	)

	const next = accepted(
		attemptTurn({
			game: actions,
			attempt,
		}),
	)

	expect(next.awards.longestRoad).toEqual(Option.some("C"))
})

it("defers a cut-induced off-turn award victory and a trade responder until turn entry", () => {
	const c = path(8)
	const a = path(5, c)

	const vertex = first(
		Array.filter(edgeAt(first(c.slice(3))).vertices, vertex =>
			edgeAt(first(c.slice(4))).vertices.includes(vertex),
		),
	)

	const branch = first(
		Array.filter(
			board.edges,
			edge => edge.vertices.includes(vertex) && ![...a, ...c].includes(edge.id),
		),
	)

	const base = cities(
		fixture({
			networks: [
				{ seat: "A", edges: a },
				{ seat: "B", edges: [branch.id] },
				{ seat: "C", edges: c },
			],
			holder: Option.some("C"),
			aBuildings: 4,
		}),
	)

	const swap = (seat: SeatId): SeatId => (seat === "A" ? "B" : seat === "B" ? "A" : seat)

	const game = Game.make({
		...base,
		roads: Array.map(base.roads, road => ({ ...road, seat: swap(road.seat) })),
		buildings: Array.map(base.buildings, building => ({ ...building, seat: swap(building.seat) })),
	})

	const cut = accepted(
		attemptTurn({
			game,
			attempt: {
				kind: "build",
				expected: { generation: game.generation, revision: game.revision, seat: "A" },
				target: { kind: "settlement", vertex },
			},
		}),
	)

	expect(cut.awards.longestRoad).toEqual(Option.some("B"))
	expect(summary(cut, "B").points).toBe(10)
	expect(actingView(cut).phase.kind).toBe("actions")

	const funded = Game.make({
		...cut,
		seats: Array.map(cut.seats, seat => ({
			...seat,
			hand: {
				lumber: seat.id === "A" ? 1 : 0,
				brick: seat.id === "B" ? 1 : 0,
				grain: 0,
				ore: 0,
				wool: 0,
			},
		})),
	})

	const expected = {
		generation: funded.generation,
		revision: funded.revision,
		seat: "A",
	} satisfies import("./index").TurnToken

	const offered = accepted(
		attemptTurn({
			game: funded,
			attempt: {
				kind: "propose-trade",
				expected,
				terms: {
					give: { lumber: 1, brick: 0, wool: 0, grain: 0, ore: 0 },
					receive: { lumber: 0, brick: 1, wool: 0, grain: 0, ore: 0 },
				},
			},
		}),
	)

	const turn = actingView(offered).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "responding") throw new Error("Expected offer")
	// Abort the test if the fixture offer lacks the required response.
	const agreed = accepted(attemptTurn({ game: offered, attempt: Option.getOrThrow(turn.accept) }))
	const offering = projectFor({ game: agreed, viewer: "A" }).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (offering.kind !== "offering") throw new Error("Expected offering")

	const traded = accepted(
		attemptTurn({ game: agreed, attempt: Option.getOrThrow(Array.head(offering.confirmations)) }),
	)

	expect(actingView(traded).phase.kind).toBe("actions")
	const actions = actingView(traded).turn

	// Abort the test when the fixture does not reach the required state.
	if (actions.kind !== "actions") throw new Error("Expected actions")
	const ended = accepted(attemptTurn({ game: traded, attempt: actions.endTurn }))
	expect(actingView(ended).phase).toEqual({ kind: "terminal", winner: "B" })
	expect(ended.progress).toEqual({
		kind: "finished",
		remaining: standardDeck(),
		winner: "B",
		turn: { seat: "B", timing: { kind: "before-roll" }, actionCardUsed: false },
	})
	roundTrip(ended)
})

it("ends a winning first free road without requiring its second placement", () => {
	const edges = path(5)

	const base = cities(
		fixture({
			networks: [{ seat: "A", edges: edges.slice(0, 4) }],
			reserved: edges,
			aBuildings: 4,
		}),
	)

	// An unexpected game phase invalidates the fixture and must fail the test.
	if (base.progress.kind !== "running") throw new Error("Expected running")
	const remaining = [...base.progress.remaining]
	remaining.splice(remaining.indexOf("road-building"), 1)

	const game = Game.make({
		...base,
		seats: Array.map(base.seats, seat =>
			seat.id === "A"
				? { ...seat, development: { ...seat.development, ready: ["road-building"] } }
				: seat,
		),
		progress: { ...base.progress, remaining },
	})

	const playing = accepted(
		attemptTurn({
			game,
			attempt: {
				kind: "play-road-building",
				expected: { generation: game.generation, revision: game.revision, seat: "A" },
			},
		}),
	)

	const winner = accepted(
		attemptTurn({
			game: playing,
			attempt: {
				kind: "free-road",
				expected: { generation: playing.generation, revision: playing.revision, seat: "A" },
				edge: first(edges.slice(4)),
			},
		}),
	)

	expect(winner.progress.kind).toBe("finished")
	expect(winner.revision).toBe(game.revision + 2)
	expect(winner.roads).toHaveLength(game.roads.length + 1)
})
