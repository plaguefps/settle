import type { SetupAttempt, SetupPlacement } from "./index"
import type { Board, Resource } from "@settle/game-model"
import { createBaseBoard, EdgeId, VertexId } from "@settle/game-model"
import { Array, Effect, Option, Record, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import {
	attemptPlacement,
	createSetup,
	projectSetup,
	Setup,
	SetupGeneration,
	SetupProjection,
	startGame,
	withFirst,
} from "./index"

const boards = await Effect.runPromise(
	Effect.forEach([0, 1, 42, 2025, 0xffffffff], seed => createBaseBoard({ seed }), {
		concurrency: 1,
	}),
)

// Abort the test if a fixture has no candidate to select.
const board = Option.getOrThrow(Array.head(boards))

// Abort the test if a fixture has no candidate to select.
const first = <T>(items: readonly T[]): T => Option.getOrThrow(Array.head(items))

const initial = () => createSetup({ board, seatCount: 3, generation: 7 })

const capture = (setup: Setup, placement: SetupPlacement): SetupAttempt => {
	const progress = projectSetup(setup).progress

	// Abort the test when the fixture does not reach the required state.
	if (progress.kind === "complete") throw new Error("No active seat")

	return { expected: progress.expected, seat: progress.seat, placement }
}

const nextAttempt = (setup: Setup): SetupAttempt => {
	const progress = projectSetup(setup).progress

	switch (progress.kind) {
		case "settlement":
			return capture(setup, { kind: "settlement", vertex: first(progress.legalVertices) })
		case "road":
			return capture(setup, { kind: "road", edge: first(progress.legalEdges) })
		case "complete":
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Setup complete")
	}
}

const accept = (setup: Setup, attempt = nextAttempt(setup)): Setup => {
	const result = attemptPlacement({ setup, attempt })

	// A rejected fixture action must abort the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.setup
}

const reject = (setup: Setup, attempt: SetupAttempt, reason: string) => {
	const before = { ...setup, placements: Array.map(setup.placements, entry => ({ ...entry })) }
	const view = projectSetup(setup)
	expect(attemptPlacement({ setup, attempt })).toEqual({
		kind: "rejected",
		reason: { kind: reason },
	})
	expect(setup).toEqual(before)
	expect(projectSetup(setup)).toEqual(view)
}

const resourceTerrain = {
	lumber: "forest",
	wool: "pasture",
	grain: "fields",
	brick: "hills",
	ore: "mountains",
} satisfies Record<Resource, string>

const resources: readonly Resource[] = ["lumber", "wool", "grain", "brick", "ore"]

const adjacentFaces = (board: Board, vertex: VertexId) =>
	Array.filterMap(board.hexes, hex =>
		hex.vertices.includes(vertex) ? Result.succeed(hex.face.terrain) : Result.failVoid,
	)

const verifyProjection = (setup: Setup) => {
	const view = projectSetup(setup)

	for (const seat of view.seats) {
		const settlements = Array.filter(view.settlements, piece => piece.seat === seat.id)
		const roads = Array.filter(view.roads, piece => piece.seat === seat.id)
		expect(seat.supply.settlements + settlements.length).toBe(5)
		expect(seat.supply.roads + roads.length).toBe(15)
		expect(seat.supply.cities).toBe(4)

		for (const resource of resources) {
			const expected = Array.filter(
				Array.flatMap(Array.drop(settlements, 1), piece =>
					adjacentFaces(setup.board, piece.vertex),
				),
				terrain => terrain === resourceTerrain[resource],
			).length

			expect(seat.hand[resource]).toBe(expected)
		}
	}

	const progress = view.progress

	if (progress.kind === "complete") return

	const candidates: readonly SetupPlacement[] =
		progress.kind === "settlement"
			? Array.map(setup.board.vertices, vertex => ({ kind: "settlement", vertex: vertex.id }))
			: Array.map(setup.board.edges, edge => ({ kind: "road", edge: edge.id }))

	for (const placement of candidates) {
		const legal =
			placement.kind === "settlement" && progress.kind === "settlement"
				? progress.legalVertices.includes(placement.vertex)
				: placement.kind === "road" &&
					progress.kind === "road" &&
					progress.legalEdges.includes(placement.edge)

		const before = { ...setup, placements: Array.map(setup.placements, entry => ({ ...entry })) }
		const result = attemptPlacement({ setup, attempt: capture(setup, placement) })
		expect(result.kind === "accepted").toBe(legal)
		expect(setup).toEqual(before)

		if (result.kind === "rejected") expect(Record.keys(result).sort()).toEqual(["kind", "reason"])
	}
}

describe("initial placement", () => {
	it.each([3, 4] satisfies readonly (3 | 4)[])(
		"completes the %i seat snake with immediate resources and conserved pieces",
		seatCount =>
			Effect.runPromise(
				Effect.gen(function* () {
					let sawDesert = false
					let sawMultiplicity = false

					for (const board of boards) {
						let setup = createSetup({ board, seatCount, generation: 0 })

						const order =
							seatCount === 3
								? ["A", "B", "C", "C", "B", "A"]
								: ["A", "B", "C", "D", "D", "C", "B", "A"]

						for (const [pair, seat] of order.entries()) {
							verifyProjection(setup)
							const progress = projectSetup(setup).progress

							// Abort the test when the fixture does not reach the required state.
							if (progress.kind !== "settlement") throw new Error("Expected settlement")
							expect(progress.seat).toBe(seat)
							expect(progress.round).toBe(pair < seatCount ? 1 : 2)

							const ranked = [...progress.legalVertices].sort((a, b) => {
								const score = (vertex: VertexId) => {
									const faces = adjacentFaces(board, vertex)

									return (
										Number(faces.includes("desert")) * 2 +
										Number(new Set(faces).size < faces.length) * 3
									)
								}

								return score(b) - score(a)
							})

							const vertex = first(ranked)
							const attempt = capture(setup, { kind: "settlement", vertex })
							setup = accept(setup, attempt)
							verifyProjection(setup)
							const roadProgress = projectSetup(setup).progress
							expect(roadProgress).toMatchObject({ kind: "road", settlement: vertex, seat })

							if (pair >= seatCount) {
								const faces = adjacentFaces(board, vertex)
								sawDesert ||= faces.includes("desert")
								sawMultiplicity ||= Array.some(
									resources,
									resource =>
										Array.filter(faces, face => face === resourceTerrain[resource]).length > 1,
								)
							}

							reject(setup, attempt, "stale")
							setup = accept(setup)
							reject(
								setup,
								attempt,
								setup.placements.length === 4 * seatCount ? "complete" : "stale",
							)

							const restored = yield* Schema.encodeEffect(Setup)(setup).pipe(
								Effect.flatMap(Schema.decodeEffect(Setup)),
							)

							expect(restored).toEqual(setup)
							const validatedView = yield* Schema.decodeEffect(SetupProjection)(projectSetup(setup))
							expect(validatedView).toEqual(projectSetup(setup))
						}

						verifyProjection(setup)
						expect(projectSetup(setup).progress).toEqual({ kind: "complete" })

						for (const seat of projectSetup(setup).seats)
							expect(seat.supply).toEqual({ settlements: 3, roads: 13, cities: 4 })
						reject(
							setup,
							{
								expected: { generation: 0, step: 4 * seatCount },
								seat: "A",
								placement: { kind: "settlement", vertex: first(board.vertices).id },
							},
							"complete",
						)
					}

					expect(sawDesert).toBe(true)
					expect(sawMultiplicity).toBe(true)
				}),
			),
	)

	it.each([
		[3, "A", ["A", "B", "C", "C", "B", "A"]],
		[3, "B", ["B", "C", "A", "A", "C", "B"]],
		[3, "C", ["C", "A", "B", "B", "A", "C"]],
		[4, "B", ["B", "C", "D", "A", "A", "D", "C", "B"]],
		[4, "D", ["D", "A", "B", "C", "C", "B", "A", "D"]],
	] as const)(
		"of %i seats, seat %s starts the snake and then rolls first",
		(seatCount, seat, order) => {
			let setup = withFirst(seat)(createSetup({ board, seatCount, generation: 0 }))
			const placed: string[] = []

			for (const _ of order) {
				placed.push(nextAttempt(setup).seat)
				setup = accept(accept(setup))
			}

			expect(placed).toEqual(order)

			for (const { supply } of projectSetup(setup).seats)
				expect(supply).toEqual({ settlements: 3, roads: 13, cities: 4 })
			expect(Result.getOrThrow(startGame({ setup })).progress).toMatchObject({
				kind: "deck-pending",
				request: { expected: { seat } },
				turn: { seat },
			})
		},
	)

	it("starts only with a seat at the table, and with seat A in a setup stored before it was drawn", () => {
		expect(() => withFirst("D")(initial())).toThrow()
		const { first: _first, ...older } = Schema.encodeSync(Setup)(initial())
		expect(Schema.decodeSync(Setup)(older)).toEqual(initial())
	})

	it("rejects stale tokens, wrong seat, phase, and unknown targets without changing state", () => {
		const setup = initial()
		const attempt = nextAttempt(setup)
		reject(setup, { ...attempt, expected: { generation: 8, step: 0 } }, "stale")
		reject(setup, { ...attempt, expected: { generation: 7, step: 1 } }, "stale")
		reject(setup, { ...attempt, seat: "D" }, "wrong-seat")
		reject(
			setup,
			{ ...attempt, placement: { kind: "road", edge: first(board.edges).id } },
			"wrong-phase",
		)
		reject(
			setup,
			{ ...attempt, placement: { kind: "settlement", vertex: VertexId.make("missing") } },
			"unknown-vertex",
		)
		const pending = accept(setup)
		reject(
			pending,
			capture(pending, { kind: "road", edge: EdgeId.make("missing") }),
			"unknown-edge",
		)
		reject(pending, capture(pending, attempt.placement), "wrong-phase")
		reject(createSetup({ board, seatCount: 3, generation: 8 }), attempt, "stale")
	})

	it("rejects occupied, adjacent, and unrelated targets including roads at older settlements", () => {
		const setup = accept(accept(initial()))
		const settlement = first(projectSetup(setup).settlements).vertex
		const road = first(projectSetup(setup).roads).edge
		reject(setup, capture(setup, { kind: "settlement", vertex: settlement }), "occupied-vertex")

		// Missing referenced board geometry must fail the test.
		const edge = Option.getOrThrow(
			Array.findFirst(board.edges, edge => edge.vertices.includes(settlement)),
		)

		const neighbor = first(Array.filter(edge.vertices, vertex => vertex !== settlement))
		reject(setup, capture(setup, { kind: "settlement", vertex: neighbor }), "adjacent-settlement")
		const pending = accept(setup)
		reject(pending, capture(pending, { kind: "road", edge: road }), "occupied-edge")

		// Missing referenced board geometry must fail the test.
		const oldRoad = Option.getOrThrow(
			Array.findFirst(board.edges, edge => edge.vertices.includes(settlement) && edge.id !== road),
		)

		reject(pending, capture(pending, { kind: "road", edge: oldRoad.id }), "unrelated-road")
	})

	it("rejects a replay when the reverse pair belongs to the same seat", () => {
		let setup = initial()

		for (let i = 0; i < 4; i++) setup = accept(setup)
		const attempt = nextAttempt(setup)
		setup = accept(accept(setup, attempt))
		expect(projectSetup(setup).progress).toMatchObject({ kind: "settlement", seat: "C" })
		reject(setup, attempt, "stale")

		const older = first(
			Array.filter(projectSetup(setup).settlements, piece => piece.seat === "C"),
		).vertex

		setup = accept(setup)

		// Missing referenced board geometry must fail the test.
		const spare = Option.getOrThrow(
			Array.findFirst(
				board.edges,
				edge =>
					edge.vertices.includes(older) &&
					!Array.some(projectSetup(setup).roads, road => road.edge === edge.id),
			),
		)

		reject(setup, capture(setup, { kind: "road", edge: spare.id }), "unrelated-road")
	})
})

describe("setup serialization", () => {
	it("roundtrips empty and pending-road states", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				for (const setup of [initial(), accept(initial())]) {
					const encoded = yield* Schema.encodeEffect(Schema.fromJsonString(Setup))(setup)
					const decoded = yield* Schema.decodeEffect(Schema.fromJsonString(Setup))(encoded)
					expect(decoded).toEqual(setup)
				}
			}),
		))
	it("rejects invalid accepted prefixes through the placement rules", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const empty = initial()
				const one = accept(empty)
				const two = accept(one)
				const vertex = first(projectSetup(two).settlements).vertex

				const neighbor = first(
					Array.filter(
						// Missing referenced board geometry must fail the test.
						Option.getOrThrow(Array.findFirst(board.edges, edge => edge.vertices.includes(vertex)))
							.vertices,
						id => id !== vertex,
					),
				)

				// Missing referenced board geometry must fail the test.
				const unrelated = Option.getOrThrow(
					Array.findFirst(board.edges, edge => !edge.vertices.includes(vertex)),
				).id

				const prefixes: readonly (readonly SetupPlacement[])[] = [
					[{ kind: "road", edge: first(board.edges).id }],
					[{ kind: "settlement", vertex: VertexId.make("unknown") }],
					[...one.placements, { kind: "road", edge: EdgeId.make("unknown") }],
					[...one.placements, { kind: "settlement", vertex: neighbor }],
					[...one.placements, { kind: "road", edge: unrelated }],
					[...two.placements, { kind: "settlement", vertex }],
					[...two.placements, { kind: "settlement", vertex: neighbor }],
					[...accept(two).placements, { kind: "road", edge: first(projectSetup(two).roads).edge }],
					Array.makeBy(13, () => first(one.placements)),
					Array.makeBy(17, () => first(one.placements)),
				]

				for (const placements of prefixes) {
					const result = yield* Schema.decodeEffect(Setup)({ ...empty, placements }).pipe(
						Effect.result,
					)

					expect(Result.isFailure(result)).toBe(true)
				}
			}),
		))
	it("bounds even an otherwise legal prefix by the seat count", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				let four = createSetup({ board, seatCount: 4, generation: 0 })

				for (let step = 0; step < 13; step++) four = accept(four)
				const valid = yield* Schema.decodeEffect(Setup)(four)
				expect(valid.placements).toHaveLength(13)

				const invalid = yield* Schema.decodeEffect(Setup)({ ...four, seatCount: 3 }).pipe(
					Effect.result,
				)

				expect(Result.isFailure(invalid)).toBe(true)
			}),
		))

	it("requires nonnegative safe generations", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				for (const generation of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Infinity]) {
					const result = yield* Schema.decodeEffect(SetupGeneration)(generation).pipe(Effect.result)

					expect(Result.isFailure(result)).toBe(true)
				}

				expect(
					createSetup({ board, seatCount: 4, generation: Number.MAX_SAFE_INTEGER }).generation,
				).toBe(Number.MAX_SAFE_INTEGER)
				expect(() => createSetup({ board, seatCount: 3, generation: -1 })).toThrow()
			}),
		))
})
