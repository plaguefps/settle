import { Board, createBaseBoard, Resource } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "./deck-fixture"
import { standardDeck } from "./game"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	Dice,
	failRoll,
	Game,
	GameRevision,
	projectSetup,
	resolveRoll,
	RollRequest,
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

const game = handoff(3)

const token = (snapshot: Game, seat: SeatId = "A"): TurnToken => ({
	generation: snapshot.generation,
	revision: snapshot.revision,
	seat,
})

const begin = (snapshot: Game, seat: SeatId = "A") =>
	accepted(
		attemptTurn({ game: snapshot, attempt: { kind: "roll", expected: token(snapshot, seat) } }),
	)

const requestFor = (snapshot: Game): RollRequest => {
	if (snapshot.progress.kind !== "running" || snapshot.progress.activity.kind !== "roll-pending")
		// Abort the test when the fixture does not reach the required state.
		throw new Error("expected pending roll")

	return snapshot.progress.activity.request
}

const roll = (snapshot: Game, dice: Dice, seat: SeatId = "A") => {
	const pending = begin(snapshot, seat)

	return accepted(resolveRoll({ game: pending, request: requestFor(pending), dice }))
}

const roundTrip = (snapshot: Game) =>
	expect(Schema.decodeSync(Game)(Schema.encodeSync(Game)(snapshot))).toEqual(snapshot)

const reject = (snapshot: Game, run: () => TurnResult, kind: string) => {
	const before = Schema.encodeSync(Game)(snapshot)
	const result = run()
	expect(result).toEqual({ kind: "rejected", reason: { kind } })
	expect(result).not.toHaveProperty("game")
	expect(snapshot).toEqual(before)
}

const fixture = (hexes: Board["hexes"], cities = false): Game =>
	Game.make({
		...game,
		board: Board.make({ ...board, hexes }),
		buildings: Array.map(game.buildings, piece => ({
			...piece,
			kind: cities ? "city" : "settlement",
		})),
		seats: Array.map(game.seats, seat => ({
			...seat,
			hand: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 },
		})),
	})

const forestFixture = (cities = false) =>
	fixture(
		Array.map(board.hexes, hex =>
			hex.face.terrain === "desert" ? hex : { ...hex, face: { terrain: "forest", number: 6 } },
		),
		cities,
	)

const scarce = (snapshot: Game, remaining: number) =>
	Game.make({
		...snapshot,
		seats: Array.map(snapshot.seats, seat => ({
			...seat,
			hand: { ...seat.hand, lumber: seat.id === "C" ? 19 - remaining : 0 },
		})),
	})

describe("guarded turn lifecycle", () => {
	for (const count of [3, 4] satisfies readonly (3 | 4)[]) {
		it(`hands off real ${count}-seat setup and rotates all seats back to A`, () => {
			let snapshot = handoff(count)

			for (const seat of SeatId.literals.slice(0, count)) {
				expect(actingView(snapshot).phase).toEqual({ kind: "awaiting-roll", seat })
				const pending = begin(snapshot, seat)
				expect(pending.revision).toBe(snapshot.revision + 1)
				expect(requestFor(pending).expected).toEqual(token(pending, seat))
				roundTrip(pending)

				const actions = accepted(
					resolveRoll({ game: pending, request: requestFor(pending), dice: [1, 1] }),
				)

				expect(actingView(actions).phase).toEqual({
					kind: "actions",
					offer: Option.none(),
					seat,
					dice: [1, 1],
				})
				roundTrip(actions)
				snapshot = accepted(
					attemptTurn({
						game: actions,
						attempt: { kind: "end-turn", expected: token(actions, seat) },
					}),
				)
				reject(
					snapshot,
					() =>
						attemptTurn({
							game: snapshot,
							attempt: { kind: "end-turn", expected: token(actions, seat) },
						}),
					"stale-token",
				)
				roundTrip(snapshot)
			}

			expect(actingView(snapshot).phase).toEqual({ kind: "awaiting-roll", seat: "A" })
			expect(snapshot.revision).toBe(game.revision + count * 3)
		})
	}

	it("rejects stale, wrong-seat, wrong-phase and restarted delivery without replacement state", () => {
		const pending = begin(game)
		const request = requestFor(pending)
		const actions = accepted(resolveRoll({ game: pending, request, dice: [1, 1] }))

		for (const attempt of [
			{ kind: "roll", expected: token(game) },
			{ kind: "end-turn", expected: token(game) },
		] satisfies TurnAttempt[])
			reject(pending, () => attemptTurn({ game: pending, attempt }), "stale-token")

		for (const snapshot of [game, pending, actions]) {
			for (const kind of ["roll", "end-turn"] as const) {
				reject(
					snapshot,
					() => attemptTurn({ game: snapshot, attempt: { kind, expected: token(snapshot, "B") } }),
					"wrong-seat",
				)
			}
		}

		for (const [snapshot, kind] of [
			[game, "end-turn"],
			[pending, "roll"],
			[pending, "end-turn"],
			[actions, "roll"],
		] as const)
			reject(
				snapshot,
				() => attemptTurn({ game: snapshot, attempt: { kind, expected: token(snapshot) } }),
				"wrong-phase",
			)
		reject(actions, () => resolveRoll({ game: actions, request, dice: [1, 1] }), "stale-token")
		reject(actions, () => failRoll({ game: actions, request }), "stale-token")
		reject(
			pending,
			() =>
				resolveRoll({ game: pending, request: { expected: token(pending, "B") }, dice: [1, 1] }),
			"wrong-seat",
		)

		reject(
			pending,
			() => failRoll({ game: pending, request: { expected: token(pending, "B") } }),
			"wrong-seat",
		)

		const restarted = Game.make({
			...pending,
			generation: 8,
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: {
					seat: { expected: { ...token(pending), generation: 8 } }.expected.seat,
					timing: { kind: "before-roll" },
					actionCardUsed: false,
				},
				activity: {
					kind: "roll-pending",
					request: { expected: { ...token(pending), generation: 8 } },
				},
			},
		})

		reject(restarted, () => resolveRoll({ game: restarted, request, dice: [1, 1] }), "stale-token")
		reject(
			game,
			() => resolveRoll({ game, request: { expected: token(game) }, dice: [1, 1] }),
			"wrong-phase",
		)
	})
	it("fails once and requires a freshly captured retry and completion", () => {
		const pending = begin(game)
		const request = requestFor(pending)
		const failed = accepted(failRoll({ game: pending, request }))
		expect(actingView(failed).phase).toEqual({ kind: "awaiting-roll", seat: "A" })
		expect(failed.revision).toBe(game.revision + 2)
		expect(failed.seats).toEqual(game.seats)
		reject(failed, () => failRoll({ game: failed, request }), "stale-token")
		reject(
			failed,
			() => attemptTurn({ game: failed, attempt: { kind: "roll", expected: token(game) } }),
			"stale-token",
		)
		const retry = begin(failed)
		reject(retry, () => resolveRoll({ game: retry, request, dice: [1, 1] }), "stale-token")
		expect(
			accepted(resolveRoll({ game: retry, request: requestFor(retry), dice: [1, 1] })).revision,
		).toBe(game.revision + 4)
	})
	it("reserves completion capacity and rejects exhausted revisions atomically", () => {
		for (const revision of [Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]) {
			const snapshot = Game.make({ ...game, revision: GameRevision.make(revision) })
			reject(
				snapshot,
				() => attemptTurn({ game: snapshot, attempt: { kind: "roll", expected: token(snapshot) } }),
				"revision-exhausted",
			)
		}

		const pending = begin(
			Game.make({ ...game, revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 11) }),
		)

		for (const result of [
			failRoll({ game: pending, request: requestFor(pending) }),
			resolveRoll({ game: pending, request: requestFor(pending), dice: [1, 1] }),
		]) {
			const finished = accepted(result)
			expect(finished.revision).toBe(Number.MAX_SAFE_INTEGER - 9)
			roundTrip(finished)
		}

		const actions = Game.make({
			...roll(game, [1, 1]),
			revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 1),
		})

		const ended = accepted(
			attemptTurn({ game: actions, attempt: { kind: "end-turn", expected: token(actions) } }),
		)

		expect(ended.revision).toBe(Number.MAX_SAFE_INTEGER)
		const exhausted = Game.make({ ...actions, revision: ended.revision })
		reject(
			exhausted,
			() =>
				attemptTurn({ game: exhausted, attempt: { kind: "end-turn", expected: token(exhausted) } }),
			"revision-exhausted",
		)
	})
	it("round-trips only implemented attempt variants and result envelopes", () => {
		for (const kind of ["roll", "end-turn"] as const) {
			const attempt = { kind, expected: token(game) }
			expect(Schema.decodeSync(TurnAttempt)(Schema.encodeSync(TurnAttempt)(attempt))).toEqual(
				attempt,
			)
			const result = attemptTurn({ game, attempt })
			expect(Schema.decodeSync(TurnResult)(Schema.encodeSync(TurnResult)(result))).toEqual(result)
		}

		expect(
			Result.isFailure(
				Schema.decodeUnknownResult(TurnAttempt)({ kind: "build", expected: token(game) }),
			),
		).toBe(true)
	})
})

describe("resource production", () => {
	it("handles all 36 dice pairs against real setup ownership and terrain", () => {
		const resourceTerrain = {
			lumber: "forest",
			wool: "pasture",
			grain: "fields",
			brick: "hills",
			ore: "mountains",
		}

		for (const one of [1, 2, 3, 4, 5, 6] as const)
			for (const two of [1, 2, 3, 4, 5, 6] as const) {
				const after = roll(game, [one, two])

				for (const seat of game.seats)
					for (const resource of Resource.literals) {
						let demand = 0

						for (const piece of game.buildings) {
							if (piece.seat !== seat.id) continue

							const vertex = first(
								Array.filter(board.vertices, vertex => vertex.id === piece.vertex),
							)

							for (const id of vertex.hexes) {
								const hex = first(Array.filter(board.hexes, hex => hex.id === id))

								if (
									hex.face.terrain !== "desert" &&
									hex.face.terrain === resourceTerrain[resource] &&
									hex.face.number === one + two
								)
									demand++
							}
						}

						expect(
							first(Array.filter(after.seats, player => player.id === seat.id)).hand[resource],
						).toBe(seat.hand[resource] + demand)
					}

				expect(after.board).toEqual(board)
				expect(after.roads).toEqual(game.roads)
				roundTrip(after)

				if (one + two === 7) {
					expect(actingView(after).phase.kind).toBe("moving-robber")
					expect(after.seats).toEqual(game.seats)

					for (const kind of ["roll", "end-turn"] as const)
						reject(
							after,
							() => attemptTurn({ game: after, attempt: { kind, expected: token(after) } }),
							"wrong-phase",
						)
					reject(
						after,
						() => failRoll({ game: after, request: { expected: token(after) } }),
						"wrong-phase",
					)
				} else
					expect(actingView(after).phase).toEqual({
						kind: "actions",
						offer: Option.none(),
						seat: "A",
						dice: [one, two],
					})
			}
	})
	it("aggregates repeated resources across hexes and owners, with double city yields", () => {
		const settlements = forestFixture()
		const cities = forestFixture(true)

		for (const snapshot of [settlements, cities]) {
			const after = roll(snapshot, [3, 3])

			for (const seat of snapshot.seats) {
				let claims = 0

				for (const piece of snapshot.buildings) {
					if (piece.seat !== seat.id) continue

					for (const hex of board.hexes) {
						if (hex.face.terrain !== "desert" && hex.vertices.includes(piece.vertex))
							claims += piece.kind === "city" ? 2 : 1
					}
				}

				expect(claims).toBeGreaterThan(1)
				expect(first(Array.filter(after.seats, player => player.id === seat.id)).hand.lumber).toBe(
					claims,
				)
			}
		}
	})
	it("pays no lumber to multiple entitled owners on shortage, including an empty bank", () => {
		for (const remaining of [0, 1]) {
			const snapshot = scarce(forestFixture(), remaining)
			expect(roll(snapshot, [3, 3]).seats).toEqual(snapshot.seats)
		}
	})
	it("pays every owner at exact bank supply and pays wool despite a lumber shortage", () => {
		const productive = first(
			Array.filter(
				board.hexes,
				hex =>
					hex.face.terrain !== "desert" &&
					Array.some(game.buildings, piece => hex.vertices.includes(piece.vertex)),
			),
		)

		const snapshot = fixture(
			Array.map(board.hexes, hex => {
				if (hex.id === productive.id) return { ...hex, face: { terrain: "pasture", number: 6 } }

				return hex.face.terrain === "desert"
					? hex
					: { ...hex, face: { terrain: "forest", number: 6 } }
			}),
		)

		let total = 0

		for (const hex of snapshot.board.hexes) {
			if (hex.face.terrain === "forest")
				total += Array.filter(snapshot.buildings, piece =>
					hex.vertices.includes(piece.vertex),
				).length
		}

		expect(total).toBeGreaterThan(1)

		for (const remaining of [0, total - 1, total]) {
			const before = scarce(snapshot, remaining)
			const after = roll(before, [3, 3])

			for (const seat of before.seats) {
				const paid = first(Array.filter(after.seats, player => player.id === seat.id))
				let demand = 0

				for (const hex of snapshot.board.hexes) {
					if (hex.face.terrain === "forest")
						demand += Array.filter(
							snapshot.buildings,
							piece => piece.seat === seat.id && hex.vertices.includes(piece.vertex),
						).length
				}

				expect(demand).toBeGreaterThan(0)
				expect(paid.hand.lumber).toBe(seat.hand.lumber + (remaining === total ? demand : 0))
				expect(paid.hand.wool).toBe(
					Array.filter(
						snapshot.buildings,
						piece => piece.seat === seat.id && productive.vertices.includes(piece.vertex),
					).length,
				)
			}
		}
	})
	it("roads never add production claims", () => {
		const extras = Array.map(
			Array.filter(
				board.edges,
				edge => !Array.some(game.roads, piece => piece.edge === edge.id),
			).slice(0, 10),
			edge => ({ edge: edge.id, seat: "A" }) satisfies Game["roads"][number],
		)

		const snapshot = Game.make({
			...forestFixture(),
			awards: { longestRoad: Option.some("A"), largestArmy: Option.none() },
			roads: [...game.roads, ...extras],
		})

		expect(roll(snapshot, [3, 3]).seats).toEqual(roll(forestFixture(), [3, 3]).seats)
	})
	it("pays a sole owner partially or exactly, while another resource pays independently", () => {
		const sole = first(
			Array.filter(
				board.hexes,
				hex =>
					hex.face.terrain !== "desert" &&
					Array.filter(game.buildings, piece => hex.vertices.includes(piece.vertex)).length === 1,
			),
		)

		const owner = first(
			Array.filter(game.buildings, piece => sole.vertices.includes(piece.vertex)),
		).seat

		const other = first(
			Array.filter(
				board.hexes,
				hex =>
					hex.id !== sole.id &&
					hex.face.terrain !== "desert" &&
					Array.some(game.buildings, piece => hex.vertices.includes(piece.vertex)),
			),
		)

		const snapshot = fixture(
			Array.map(board.hexes, hex => {
				if (hex.id === sole.id) return { ...hex, face: { terrain: "forest", number: 6 } }

				if (hex.id === other.id) return { ...hex, face: { terrain: "pasture", number: 6 } }

				return hex.face.terrain === "desert" ? hex : { ...hex, face: { ...hex.face, number: 2 } }
			}),
			true,
		)

		for (const remaining of [0, 1, 2, 3]) {
			const before = scarce(snapshot, remaining)
			const after = roll(before, [3, 3])

			for (const seat of before.seats) {
				const paid = first(Array.filter(after.seats, player => player.id === seat.id))
				expect(paid.hand.lumber).toBe(
					seat.hand.lumber + (seat.id === owner ? Math.min(remaining, 2) : 0),
				)
				expect(paid.hand.wool).toBe(
					Array.filter(
						snapshot.buildings,
						piece => piece.seat === seat.id && other.vertices.includes(piece.vertex),
					).length * 2,
				)
			}

			roundTrip(after)
		}
	})
})

describe("moved-live robber fixture production", () => {
	for (const cities of [false, true]) {
		it(`blocks ${cities ? "cities" : "settlements"} only on its live hex and conserves every resource`, () => {
			const initial = forestFixture(cities)

			const blocked = first(
				Array.filter(
					initial.board.hexes,
					hex =>
						hex.face.terrain !== "desert" &&
						Array.some(
							initial.buildings,
							piece =>
								hex.vertices.includes(piece.vertex) &&
								Array.some(
									initial.board.hexes,
									other =>
										other.id !== hex.id &&
										other.face.terrain !== "desert" &&
										other.vertices.includes(piece.vertex),
								),
						),
				),
			)

			const snapshot = Game.make({ ...initial, robber: blocked.id })
			const before = Schema.encodeSync(Game)(snapshot)
			const after = roll(snapshot, [3, 3])
			const unblocked = roll(initial, [3, 3])

			for (const seat of snapshot.seats) {
				const lost =
					Array.filter(
						snapshot.buildings,
						piece => piece.seat === seat.id && blocked.vertices.includes(piece.vertex),
					).length * (cities ? 2 : 1)

				const paid = first(Array.filter(after.seats, player => player.id === seat.id))
				expect(paid.hand.lumber).toBe(
					first(Array.filter(unblocked.seats, player => player.id === seat.id)).hand.lumber - lost,
				)
			}

			expect(
				Array.some(
					snapshot.buildings,
					piece =>
						blocked.vertices.includes(piece.vertex) &&
						Array.some(
							snapshot.board.hexes,
							hex =>
								hex.id !== blocked.id &&
								hex.face.terrain !== "desert" &&
								hex.vertices.includes(piece.vertex),
						),
				),
			).toBe(true)

			for (const resource of Resource.literals)
				expect(
					actingView(after).bank[resource] +
						Array.reduce(after.seats, 0, (sum, seat) => sum + seat.hand[resource]),
				).toBe(19)
			expect(snapshot).toEqual(before)
			expect(after.board).toEqual(snapshot.board)
			expect(after.board.robber).toBe(board.robber)
			expect(after.robber).toBe(blocked.id)
		})
	}

	it("removes blocked claimants before multi-owner shortage becomes sole-owner partial payment", () => {
		const soleHexes = Array.filter(
			board.hexes,
			hex =>
				hex.face.terrain !== "desert" &&
				Array.filter(game.buildings, piece => hex.vertices.includes(piece.vertex)).length === 1,
		)

		const one = first(soleHexes)

		const owner = first(
			Array.filter(game.buildings, piece => one.vertices.includes(piece.vertex)),
		).seat

		const two = first(
			Array.filter(
				soleHexes,
				hex =>
					first(Array.filter(game.buildings, piece => hex.vertices.includes(piece.vertex))).seat !==
					owner,
			),
		)

		const initial = scarce(
			fixture(
				Array.map(board.hexes, hex => {
					if (hex.id === one.id || hex.id === two.id)
						return { ...hex, face: { terrain: "forest", number: 6 } }

					return hex.face.terrain === "desert" ? hex : { ...hex, face: { ...hex.face, number: 2 } }
				}),
				true,
			),
			1,
		)

		expect(roll(initial, [3, 3]).seats).toEqual(initial.seats)
		const moved = Game.make({ ...initial, robber: two.id })
		const after = roll(moved, [3, 3])

		for (const seat of initial.seats)
			expect(first(Array.filter(after.seats, player => player.id === seat.id)).hand.lumber).toBe(
				seat.hand.lumber + (seat.id === owner ? 1 : 0),
			)
		expect(actingView(after).bank.lumber).toBe(0)
		expect(after.board).toEqual(initial.board)
	})
})

it("preserves turn facts through roll failure and success and resets the incoming turn", () => {
	const source = Game.make({
		...game,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { ...game.progress.turn, actionCardUsed: true },
			activity: { kind: "ready", offer: Option.none() },
		},
	})

	const pending = begin(source)
	const failed = accepted(failRoll({ game: pending, request: requestFor(pending) }))
	expect(failed.progress).toEqual(source.progress)
	const retried = begin(failed)
	const done = accepted(resolveRoll({ game: retried, request: requestFor(retried), dice: [2, 3] }))
	expect(done.progress).toEqual({
		kind: "running",
		remaining: standardDeck(),
		turn: { seat: "A", timing: { kind: "after-roll", dice: [2, 3] }, actionCardUsed: true },
		activity: { kind: "ready", offer: Option.none() },
	})

	const ended = accepted(
		attemptTurn({ game: done, attempt: { kind: "end-turn", expected: token(done) } }),
	)

	expect(ended.progress).toEqual({
		kind: "running",
		remaining: standardDeck(),
		turn: { seat: "B", timing: { kind: "before-roll" }, actionCardUsed: false },
		activity: { kind: "ready", offer: Option.none() },
	})
})

it("rejects invalid timing, seven context, offers and request ownership at the Game boundary", () => {
	const before = { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false } as const
	const after = { ...before, timing: { kind: "after-roll", dice: [2, 3] } } as const
	const pending = begin(game)
	const request = requestFor(pending)

	const offer = {
		from: "A",
		openedRevision: pending.revision,
		responses: [
			{ seat: "B", response: { kind: "pending" } },
			{ seat: "C", response: { kind: "pending" } },
		],
		terms: {
			give: { lumber: 1, wool: 0, grain: 0, brick: 0, ore: 0 },
			receive: { lumber: 0, wool: 1, grain: 0, brick: 0, ore: 0 },
		},
	}

	for (const progress of [
		{
			kind: "running",
			remaining: standardDeck(),
			turn: after,
			activity: { kind: "roll-pending", request },
		},
		{
			kind: "running",
			remaining: standardDeck(),
			turn: { ...before, seat: "B" },
			activity: { kind: "roll-pending", request },
		},
		{
			kind: "running",
			remaining: standardDeck(),
			turn: before,
			activity: { kind: "moving-robber", cause: "seven" },
		},
		{
			kind: "running",
			remaining: standardDeck(),
			turn: after,
			activity: { kind: "moving-robber", cause: "seven" },
		},
		{
			kind: "running",
			remaining: standardDeck(),
			turn: before,
			activity: { kind: "ready", offer: Option.some(offer) },
		},
	])
		expect(Result.isFailure(Schema.decodeUnknownResult(Game)({ ...pending, progress }))).toBe(true)
})

it("allows an exhausted incoming before-roll frame without imposing a roll reserve", () => {
	const source = Game.make({
		...roll(game, [2, 3]),
		revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 1),
	})

	const ended = accepted(
		attemptTurn({ game: source, attempt: { kind: "end-turn", expected: token(source) } }),
	)

	expect(ended.revision).toBe(Number.MAX_SAFE_INTEGER)
	expect(ended.progress.turn).toEqual({
		seat: "B",
		timing: { kind: "before-roll" },
		actionCardUsed: false,
	})
	expect(actingView(ended).turn).toEqual({
		kind: "unavailable",
		reason: "revision-exhausted",
	})
	roundTrip(ended)
})
