import { Board, createBaseBoard, EdgeId, Resource, VertexId } from "@settle/game-model"
import { Array, Effect, Equal, Option, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "./deck-fixture"
import { standardDeck } from "./game"
import {
	attemptPlacement,
	attemptTurn,
	BuildAttempt,
	BuildingCosts,
	BuildTarget,
	createSetup,
	Game,
	GameRevision,
	PlayerView,
	projectFor,
	projectDraw,
	projectSetup,
	resolveRoll,
	SeatId,
	startGame,
	TurnAttempt,
	TurnResult,
	TurnToken,
} from "./index"
import { actingView } from "./view-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

// Abort the test if a fixture has no candidate to select.
const first = <T>(items: readonly T[]): T => Option.getOrThrow(Array.head(items))

const accepted = (result: TurnResult): Game => {
	// A rejected fixture action must abort the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

const handoff = (seatCount: 3 | 4): Game => {
	let setup = createSetup({ board, seatCount, generation: 7 })

	for (;;) {
		const progress = projectSetup(setup).progress

		if (progress.kind === "complete")
			// Abort the fixture if completed setup cannot start a game.
			return startGame({ setup }).pipe(Result.getOrThrow, initializeFixtureDeck)

		const placement =
			progress.kind === "settlement"
				? ({ kind: "settlement", vertex: first(progress.legalVertices) } as const)
				: ({ kind: "road", edge: first(progress.legalEdges) } as const)

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture action must abort the test.
		if (result.kind === "rejected") throw new Error(result.reason.kind)
		setup = result.setup
	}
}

const base = handoff(3)

const token = (game: Game): TurnToken => ({
	generation: game.generation,
	revision: game.revision,
	seat: game.progress.turn.seat,
})

const buy = (game: Game, target: BuildTarget): BuildAttempt => ({
	kind: "build",
	expected: token(game),
	target,
})

const apply = (game: Game, target: BuildTarget) =>
	accepted(attemptTurn({ game, attempt: buy(game, target) }))

const roll = (game: Game, dice: typeof import("./index").Dice.Type = [1, 1]): Game => {
	const view = actingView(game)

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (view.turn.kind !== "awaiting-roll") throw new Error("expected roll")
	const pending = accepted(attemptTurn({ game, attempt: view.turn.roll }))

	if (pending.progress.kind !== "running" || pending.progress.activity.kind !== "roll-pending")
		// Abort the test when the fixture does not reach the required state.
		throw new Error("expected pending")
	expect(projectDraw({ game: pending })).toEqual(
		Option.some({ kind: "roll-pending", request: pending.progress.activity.request }),
	)

	return accepted(resolveRoll({ game: pending, request: pending.progress.activity.request, dice }))
}

const funded = (game: Game = roll(base)): Game =>
	Game.make({
		...game,
		seats: Array.map(game.seats, seat => ({
			...seat,
			hand: {
				lumber: seat.id === "A" ? 19 : 0,
				wool: seat.id === "A" ? 19 : 0,
				grain: seat.id === "A" ? 19 : 0,
				brick: seat.id === "A" ? 19 : 0,
				ore: seat.id === "A" ? 19 : 0,
			},
		})),
	})

const builds = (game: Game) => {
	const turn = actingView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "actions") throw new Error("expected actions")

	return turn.builds
}

const targetOf = (game: Game, kind: BuildTarget["kind"]) =>
	first(Array.filter(builds(game), attempt => attempt.target.kind === kind)).target

const reject = (game: Game, attempt: TurnAttempt, kind: string) => {
	const before = Schema.encodeSync(Game)(game)
	const roads = game.roads
	const buildings = game.buildings
	const seats = game.seats
	expect(attemptTurn({ game, attempt })).toEqual({ kind: "rejected", reason: { kind } })
	expect(game).toEqual(before)
	expect(game.roads).toBe(roads)
	expect(game.buildings).toBe(buildings)
	expect(game.seats).toBe(seats)
}

const aView = (game: Game) => {
	const view = projectFor({ game, viewer: "A" })

	return { ...first(Array.filter(view.seats, seat => seat.id === "A")), hand: view.own.hand }
}

const roundTrip = (game: Game) => {
	expect(Schema.decodeSync(Game)(Schema.encodeSync(Game)(game))).toEqual(game)
	const view = actingView(game)
	expect(Schema.decodeSync(PlayerView)(Schema.encodeSync(PlayerView)(view))).toEqual(view)
}

const freeVertex = (game: Game) =>
	first(
		Array.filter(
			board.vertices,
			vertex =>
				!Array.some(game.buildings, building => building.vertex === vertex.id) &&
				!Array.some(
					board.edges,
					edge =>
						edge.vertices.includes(vertex.id) &&
						Array.some(game.buildings, building => edge.vertices.includes(building.vertex)),
				),
		),
	)

const addBuilding = (game: Game, kind: "settlement" | "city") => {
	const vertex = freeVertex(game)

	const edge = first(
		Array.filter(
			board.edges,
			edge =>
				edge.vertices.includes(vertex.id) && !Array.some(game.roads, road => road.edge === edge.id),
		),
	)

	return Game.make({
		...game,
		roads: [...game.roads, { edge: edge.id, seat: "A" }],
		buildings: [...game.buildings, { vertex: vertex.id, seat: "A", kind }],
	})
}

const withSettlementTarget = (game: Game) => {
	const vertex = freeVertex(game)

	const edge = first(
		Array.filter(
			board.edges,
			edge =>
				edge.vertices.includes(vertex.id) && !Array.some(game.roads, road => road.edge === edge.id),
		),
	)

	return {
		game: Game.make({ ...game, roads: [...game.roads, { edge: edge.id, seat: "A" }] }),
		target: { kind: "settlement", vertex: vertex.id } satisfies BuildTarget,
	}
}

describe("construction after real setup handoff", () => {
	for (const count of [3, 4] as const)
		it(`projects and rolls real ${count}-seat setup`, () => {
			const game = handoff(count)

			const setupView = projectSetup(createSetup({ board, seatCount: count, generation: 7 }))

			expect(Array.map(actingView(game).seats, seat => seat.color)).toEqual(
				Array.map(setupView.seats, seat => seat.color),
			)
			const actions = roll(game)
			expect(actingView(actions).turn.kind).toBe("actions")
			roundTrip(actions)
		})
	it("pays exact costs, changes occupancy and returns cards to bank for every build", () => {
		expect(BuildingCosts).toEqual({
			road: { brick: 1, lumber: 1, wool: 0, grain: 0, ore: 0 },
			settlement: { brick: 1, lumber: 1, wool: 1, grain: 1, ore: 0 },
			city: { brick: 0, lumber: 0, wool: 0, grain: 2, ore: 3 },
		})
		const rich = funded()
		const settlement = withSettlementTarget(rich)

		for (const [game, target] of [
			[rich, targetOf(rich, "road")],
			[settlement.game, settlement.target],
			[rich, targetOf(rich, "city")],
		] as const) {
			const before = actingView(game)
			const after = apply(game, target)
			expect(after.revision).toBe(game.revision + 1)
			expect(actingView(after).phase).toEqual(actingView(game).phase)

			for (const resource of Resource.literals) {
				expect(aView(after).hand[resource]).toBe(
					aView(game).hand[resource] - BuildingCosts[target.kind][resource],
				)
				expect(actingView(after).bank[resource]).toBe(
					before.bank[resource] + BuildingCosts[target.kind][resource],
				)
			}

			if (target.kind === "road") {
				expect(after.roads).toContainEqual({ edge: target.edge, seat: "A" })
				expect(aView(after).supply.roads).toBe(aView(game).supply.roads - 1)
			} else {
				expect(after.buildings).toContainEqual({
					vertex: target.vertex,
					seat: "A",
					kind: target.kind,
				})
				expect(Array.filter(after.buildings, piece => piece.vertex === target.vertex)).toHaveLength(
					1,
				)
				expect(aView(after).supply.settlements).toBe(
					aView(game).supply.settlements + (target.kind === "city" ? 1 : -1),
				)
				expect(aView(after).supply.cities).toBe(
					aView(game).supply.cities - (target.kind === "city" ? 1 : 0),
				)
			}

			expect(
				Schema.decodeSync(BuildAttempt)(Schema.encodeSync(BuildAttempt)(buy(game, target))),
			).toEqual(buy(game, target))
			roundTrip(after)
		}
	})
	it("allows several purchases without reroll and preserves end-turn and next roll", () => {
		let game = funded()

		for (const kind of ["road", "city", "road"] as const) game = apply(game, targetOf(game, kind))
		const turn = actingView(game).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("expected actions")
		const next = accepted(attemptTurn({ game, attempt: turn.endTurn }))
		expect(actingView(next).phase).toEqual({ kind: "awaiting-roll", seat: "B" })
		expect(actingView(roll(next)).phase).toEqual({
			kind: "actions",
			offer: Option.none(),
			seat: "B",
			dice: [1, 1],
		})
	})
	it("upgrading a settlement doubles its subsequent production", () => {
		const game = funded()
		const target = targetOf(game, "city")

		// Abort the test when the fixture does not reach the required state.
		if (target.kind !== "city") throw new Error("expected city")

		const hex = first(
			Array.filter(
				board.hexes,
				hex => hex.vertices.includes(target.vertex) && hex.face.terrain !== "desert",
			),
		)

		const custom = Board.make({
			...board,
			hexes: Array.map(board.hexes, candidate =>
				candidate.id === hex.id
					? { ...candidate, face: { terrain: "forest", number: 6 } }
					: candidate.face.terrain === "desert"
						? candidate
						: { ...candidate, face: { ...candidate.face, number: 2 } },
			),
		})

		const upgraded = apply(Game.make({ ...game, board: custom }), target)

		for (const [snapshot, expected] of [
			[Game.make({ ...game, board: custom }), 1],
			[upgraded, 2],
		] as const) {
			const waiting = Game.make({
				...snapshot,
				progress: {
					kind: "running",
					remaining: standardDeck(),
					turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
					activity: { kind: "ready", offer: Option.none() },
				},
				seats: Array.map(snapshot.seats, seat => ({
					...seat,
					hand: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 },
				})),
			})

			expect(aView(roll(waiting, [3, 3])).hand.lumber).toBe(expected)
		}
	})
})

describe("deterministic construction and scarcity fixtures", () => {
	it("rejects unknown and occupied IDs, city on empty, own city or opponent", () => {
		const game = funded()

		for (const [target, reason] of [
			[{ kind: "road", edge: EdgeId.make("unknown") }, "unknown-edge"],
			[{ kind: "settlement", vertex: VertexId.make("unknown") }, "unknown-vertex"],
			[{ kind: "city", vertex: VertexId.make("unknown") }, "unknown-vertex"],
			[{ kind: "road", edge: first(game.roads).edge }, "occupied-edge"],
			[{ kind: "settlement", vertex: first(game.buildings).vertex }, "occupied-vertex"],
			[{ kind: "city", vertex: freeVertex(game).id }, "not-owned-settlement"],
			[
				{
					kind: "city",
					vertex: first(Array.filter(game.buildings, piece => piece.seat === "B")).vertex,
				},
				"not-owned-settlement",
			],
		] satisfies readonly [BuildTarget, string][])
			reject(game, buy(game, target), reason)
		const city = targetOf(game, "city")
		const after = apply(game, city)
		reject(after, buy(after, city), "not-owned-settlement")
	})
	it("rejects each individually missing cost resource", () => {
		const rich = funded()
		const settlement = withSettlementTarget(rich)

		for (const [snapshot, target] of [
			[rich, targetOf(rich, "road")],
			[settlement.game, settlement.target],
			[rich, targetOf(rich, "city")],
		] as const) {
			for (const resource of Resource.literals) {
				if (BuildingCosts[target.kind][resource] === 0) continue

				const game = Game.make({
					...snapshot,
					seats: Array.map(snapshot.seats, seat =>
						seat.id === "A"
							? {
									...seat,
									hand: { ...seat.hand, [resource]: BuildingCosts[target.kind][resource] - 1 },
								}
							: seat,
					),
				})

				reject(game, buy(game, target), "unaffordable")
				expect(Array.some(builds(game), attempt => attempt.target.kind === target.kind)).toBe(false)
			}
		}
	})
	it("rejects exhausted five settlements, four cities and fifteen roads", () => {
		let settlements = funded()

		while (aView(settlements).supply.settlements > 0)
			settlements = addBuilding(settlements, "settlement")
		const settlement = withSettlementTarget(settlements)
		reject(settlement.game, buy(settlement.game, settlement.target), "piece-supply")
		const returned = apply(settlement.game, targetOf(settlement.game, "city"))
		expect(aView(returned).supply.settlements).toBe(1)
		expect(aView(apply(returned, settlement.target)).supply.settlements).toBe(0)
		let cities = funded()

		while (aView(cities).supply.cities > 0) cities = addBuilding(cities, "city")
		reject(
			cities,
			buy(cities, {
				kind: "city",
				vertex: first(
					Array.filter(
						cities.buildings,
						piece => piece.seat === "A" && piece.kind === "settlement",
					),
				).vertex,
			}),
			"piece-supply",
		)
		let roads = funded()

		while (aView(roads).supply.roads > 1) roads = apply(roads, targetOf(roads, "road"))
		const options = Array.filter(builds(roads), attempt => attempt.target.kind === "road")
		expect(options.length).toBeGreaterThan(1)
		roads = accepted(attemptTurn({ game: roads, attempt: first(options) }))
		reject(roads, buy(roads, first(options.slice(1)).target), "piece-supply")

		for (const game of [settlement.game, cities, roads]) roundTrip(game)
	})
	it("rejects duplicates, stale generation/revision, wrong seat and every non-actions phase", () => {
		const game = funded()
		const attempt = buy(game, targetOf(game, "road"))
		const after = accepted(attemptTurn({ game, attempt }))
		reject(after, attempt, "stale-token")

		for (const expected of [
			{ ...attempt.expected, generation: 8 },
			{ ...attempt.expected, revision: GameRevision.make(1) },
		])
			reject(game, { ...attempt, expected }, "stale-token")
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
					seat: { expected: token(game) }.expected.seat,
					timing: { kind: "before-roll" },
					actionCardUsed: false,
				},
				activity: { kind: "roll-pending", request: { expected: token(game) } },
			},
			{
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
				activity: { kind: "moving-robber", cause: "seven" },
			},
		] satisfies Game["progress"][]) {
			const snapshot = Game.make({ ...game, progress })
			reject(snapshot, buy(snapshot, attempt.target), "wrong-phase")
		}

		const exhausted = Game.make({ ...game, revision: GameRevision.make(Number.MAX_SAFE_INTEGER) })
		reject(exhausted, buy(exhausted, attempt.target), "revision-exhausted")
	})
})

describe("shared legality query", () => {
	it("advertises exactly legal topology targets with sufficient funds", () => {
		const rich = funded()
		const fixture = withSettlementTarget(rich).game

		for (const game of [rich, fixture]) {
			const advertised = Array.map(builds(game), attempt => attempt.target)

			const targets: BuildTarget[] = [
				...Array.map(board.edges, edge => ({ kind: "road", edge: edge.id }) satisfies BuildTarget),
				...Array.flatMap(
					board.vertices,
					vertex =>
						[
							{ kind: "settlement", vertex: vertex.id },
							{ kind: "city", vertex: vertex.id },
						] satisfies BuildTarget[],
				),
			]

			const ownedRoads = Array.map(
				Array.filter(game.roads, road => road.seat === "A"),
				road => road.edge,
			)

			const occupiedVertices = Array.map(game.buildings, piece => piece.vertex)

			const forbiddenVertices = Array.flatMap(game.buildings, piece => {
				const vertex = first(Array.filter(board.vertices, vertex => vertex.id === piece.vertex))

				return Array.flatMap(
					Array.filter(board.edges, edge => vertex.edges.includes(edge.id)),
					(edge: Board["edges"][number]) => edge.vertices,
				)
			})

			const roadFrontier = Array.flatMap(
				Array.filter(board.vertices, vertex => {
					if (occupiedVertices.includes(vertex.id))
						return Array.some(
							game.buildings,
							piece => piece.vertex === vertex.id && piece.seat === "A",
						)

					return Array.some(vertex.edges, edge => ownedRoads.includes(edge))
				}),
				(vertex: Board["vertices"][number]) => vertex.edges,
			)

			const expectedTargets = Array.filter(targets, target => {
				if (target.kind === "road")
					return (
						roadFrontier.includes(target.edge) &&
						!Array.some(game.roads, road => road.edge === target.edge)
					)

				if (target.kind === "city")
					return Array.some(
						game.buildings,
						piece =>
							piece.vertex === target.vertex && piece.seat === "A" && piece.kind === "settlement",
					)
				const vertex = first(Array.filter(board.vertices, vertex => vertex.id === target.vertex))

				return (
					!forbiddenVertices.includes(target.vertex) &&
					Array.some(vertex.edges, edge => ownedRoads.includes(edge))
				)
			})

			expect(advertised).toEqual(expectedTargets)

			let legalCount = 0
			let forbiddenCount = 0

			for (const target of targets) {
				const result = attemptTurn({ game, attempt: buy(game, target) })

				if (Array.some(advertised, offered => Equal.equals(offered, target))) {
					expect(result.kind).toBe("accepted")
					roundTrip(accepted(result))
					legalCount++
				} else {
					expect(result.kind).toBe("rejected")
					forbiddenCount++
				}
			}

			expect(legalCount).toBeGreaterThan(0)
			expect(forbiddenCount).toBeGreaterThan(0)
		}
	})
	it("checks distance against both own and opponent cities and requires an owned road", () => {
		const rich = funded()

		for (const seat of ["A", "B"] satisfies SeatId[]) {
			const piece = first(Array.filter(rich.buildings, piece => piece.seat === seat))

			const game = Game.make({
				...rich,
				buildings: Array.map(rich.buildings, building =>
					building === piece ? { ...building, kind: "city" } : building,
				),
			})

			for (const edge of Array.filter(board.edges, edge => edge.vertices.includes(piece.vertex))) {
				const vertex = first(Array.filter(edge.vertices, vertex => vertex !== piece.vertex))
				reject(game, buy(game, { kind: "settlement", vertex }), "distance")
			}
		}

		const vertex = first(
			Array.filter(
				board.vertices,
				vertex =>
					!Array.some(rich.buildings, piece => piece.vertex === vertex.id) &&
					!Array.some(
						board.edges,
						edge =>
							edge.vertices.includes(vertex.id) &&
							Array.some(rich.buildings, piece => edge.vertices.includes(piece.vertex)),
					) &&
					!Array.some(rich.roads, road =>
						Array.some(
							board.edges,
							edge => edge.id === road.edge && edge.vertices.includes(vertex.id),
						),
					),
			),
		)

		reject(rich, buy(rich, { kind: "settlement", vertex: vertex.id }), "disconnected")
	})
	it("blocks connection through either opponent endpoint but allows extension beyond the cut", () => {
		const rich = funded()
		const blockedEndpoints: number[] = []
		let verified = 0

		for (const piece of Array.filter(rich.buildings, piece => piece.seat !== "A")) {
			const free = Array.filter(
				board.edges,
				edge =>
					edge.vertices.includes(piece.vertex) &&
					!Array.some(rich.roads, road => road.edge === edge.id) &&
					!Array.some(
						edge.vertices,
						vertex =>
							vertex !== piece.vertex &&
							Array.some(
								rich.roads,
								road =>
									road.seat === "A" &&
									Array.some(
										board.edges,
										owned => owned.id === road.edge && owned.vertices.includes(vertex),
									),
							),
					),
			)

			if (free.length < 2) continue

			const incident = first(
				Array.filter(free, candidate => {
					const beyond = first(Array.filter(candidate.vertices, vertex => vertex !== piece.vertex))

					return Array.some(
						board.edges,
						edge =>
							edge.id !== candidate.id &&
							edge.vertices.includes(beyond) &&
							!Array.some(rich.roads, road => road.edge === edge.id),
					)
				}),
			)

			const candidate = first(Array.filter(free, edge => edge.id !== incident.id))
			const game = Game.make({ ...rich, roads: [...rich.roads, { edge: incident.id, seat: "A" }] })

			for (const vertices of [
				candidate.vertices,
				[candidate.vertices[1], candidate.vertices[0]],
			] satisfies readonly (readonly [VertexId, VertexId])[]) {
				const oriented = Game.make({
					...game,
					board: Board.make({
						...board,
						edges: Array.map(board.edges, edge =>
							edge.id === candidate.id ? { ...edge, vertices } : edge,
						),
					}),
				})

				reject(oriented, buy(oriented, { kind: "road", edge: candidate.id }), "disconnected")
				blockedEndpoints.push(vertices.indexOf(piece.vertex))
			}

			const beyond = first(Array.filter(incident.vertices, vertex => vertex !== piece.vertex))

			const extension = first(
				Array.filter(
					board.edges,
					edge =>
						edge.id !== incident.id &&
						edge.vertices.includes(beyond) &&
						!Array.some(game.roads, road => road.edge === edge.id),
				),
			)

			const after = apply(game, { kind: "road", edge: extension.id })
			expect(after.roads).toContainEqual({ edge: extension.id, seat: "A" })
			verified++
		}

		expect(verified).toBeGreaterThan(0)
		expect(blockedEndpoints).toContain(0)
		expect(blockedEndpoints).toContain(1)
	})
	it("permits closing a road loop and branching from an empty owned junction", () => {
		const rich = funded()

		const hex = first(
			Array.filter(
				board.hexes,
				hex =>
					Array.every(hex.edges, id => !Array.some(rich.roads, road => road.edge === id)) &&
					Array.every(
						hex.vertices,
						id => !Array.some(rich.buildings, piece => piece.vertex === id),
					),
			),
		)

		const closing = first(hex.edges)

		const game = Game.make({
			...rich,
			awards: { longestRoad: Option.some("A"), largestArmy: Option.none() },
			roads: [
				...rich.roads,
				...Array.map(
					Array.filter(hex.edges, edge => edge !== closing),
					edge => ({ edge, seat: "A" }) satisfies Game["roads"][number],
				),
			],
		})

		const closed = apply(game, { kind: "road", edge: closing })

		const branch = first(
			Array.filter(
				board.edges,
				edge =>
					!hex.edges.includes(edge.id) &&
					Array.some(edge.vertices, vertex => hex.vertices.includes(vertex)) &&
					!Array.some(closed.roads, road => road.edge === edge.id),
			),
		)

		expect(apply(closed, { kind: "road", edge: branch.id }).roads).toContainEqual({
			edge: branch.id,
			seat: "A",
		})
	})
	it("offers only executable captured actions at revision boundaries and preserves phases", () => {
		for (const initial of [base, funded()])
			for (const revision of [
				Number.MAX_SAFE_INTEGER - 2,
				Number.MAX_SAFE_INTEGER - 1,
				Number.MAX_SAFE_INTEGER,
			]) {
				const game = Game.make({ ...initial, revision: GameRevision.make(revision) })
				const view = actingView(game)
				expect(
					game.progress.turn.timing.kind === "after-roll" ? view.phase : view.phase.kind,
				).toEqual(
					game.progress.turn.timing.kind === "after-roll"
						? {
								kind: "actions",
								seat: game.progress.turn.seat,
								dice: game.progress.turn.timing.dice,
								offer: Option.none(),
							}
						: "awaiting-roll",
				)

				if (view.turn.kind === "awaiting-roll")
					expect(attemptTurn({ game, attempt: view.turn.roll }).kind).toBe("accepted")
				else if (view.turn.kind === "actions") {
					for (const attempt of [...view.turn.builds, view.turn.endTurn])
						expect(attemptTurn({ game, attempt }).kind).toBe("accepted")
				} else expect(view.turn).toEqual({ kind: "unavailable", reason: "revision-exhausted" })
				roundTrip(game)
			}

		const seven = roll(base, [3, 4])
		expect(actingView(seven).turn.kind).toBe("moving-robber")
	})
})
