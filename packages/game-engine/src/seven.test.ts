import { createBaseBoard, Resource } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "./deck-fixture"
import { standardDeck } from "./game"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	CardVector,
	failTheft,
	Game,
	GameProgress,
	GameRevision,
	PlayerView,
	projectDraw,
	projectSetup,
	resolveRoll,
	resolveTheft,
	startGame,
	TheftIndex,
	type TurnAttempt,
	type TurnResult,
} from "./index"
import { actingView } from "./view-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

// Abort the test if a fixture has no candidate to select.
const first = <T>(items: readonly T[]) => Option.getOrThrow(Array.head(items))

const accept = (result: TurnResult) => {
	// A rejected fixture action must abort the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

const initial = (seatCount: 3 | 4) => {
	let setup = createSetup({ board, seatCount, generation: 4 })

	for (;;) {
		const p = projectSetup(setup).progress

		// Abort the fixture if completed setup cannot start a game.
		if (p.kind === "complete") return initializeFixtureDeck(Result.getOrThrow(startGame({ setup })))

		const result = attemptPlacement({
			setup,
			attempt: {
				expected: p.expected,
				seat: p.seat,
				placement:
					p.kind === "road"
						? { kind: "road", edge: first(p.legalEdges) }
						: { kind: "settlement", vertex: first(p.legalVertices) },
			},
		})

		// A rejected fixture action must abort the test.
		if (result.kind === "rejected") throw new Error(result.reason.kind)
		setup = result.setup
	}
}

const empty = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

const submit = (game: Game, attempt: TurnAttempt) => accept(attemptTurn({ game, attempt }))

const seven = (game: Game) => {
	const turn = actingView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "awaiting-roll") throw new Error("roll")
	const pending = submit(game, turn.roll)

	if (pending.progress.kind !== "running" || pending.progress.activity.kind !== "roll-pending")
		// Abort the test when the fixture does not reach the required state.
		throw new Error("pending")

	return accept(
		resolveRoll({ game: pending, request: pending.progress.activity.request, dice: [3, 4] }),
	)
}

const roundTrip = (game: Game) => {
	expect(Schema.decodeSync(Game)(Schema.encodeSync(Game)(game))).toEqual(game)
	const view = actingView(game)
	expect(Schema.decodeSync(PlayerView)(Schema.encodeSync(PlayerView)(view))).toEqual(view)
}

const pendingTheft = (count = 25) => {
	const base = initial(3)

	const game = Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "moving-robber", cause: "seven" },
		},
		seats: Array.map(base.seats, s => ({
			...s,
			hand: s.id === "A" ? { ...empty, brick: 19, lumber: count - 19 } : empty,
		})),
	})

	const turn = actingView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "moving-robber") throw new Error("move")

	const move = first(
		Array.filter(turn.moves, move =>
			Array.some(
				game.buildings,
				b =>
					b.seat === "A" &&
					first(Array.filter(game.board.hexes, h => h.id === move.target.hex)).vertices.includes(
						b.vertex,
					),
			),
		),
	)

	const moved = submit(game, move)
	const choices = actingView(moved).turn

	// Abort the test when the fixture does not reach the required state.
	if (choices.kind !== "choosing-victim") throw new Error("victim")

	return submit(moved, first(Array.filter(choices.choices, a => a.victim === "A")))
}

describe("seven resolution", () => {
	for (const count of [3, 4] as const)
		it(`${count} seats discard once in roster order with roller C`, () => {
			const base = initial(count)
			const totals = [19, 8, 9, 7]

			const game = Game.make({
				...base,
				progress: {
					kind: "running",
					remaining: standardDeck(),
					turn: { seat: "C", timing: { kind: "before-roll" }, actionCardUsed: false },
					activity: { kind: "ready", offer: Option.none() },
				},
				seats: Array.map(base.seats, (s, i) => ({
					...s,
					hand: { ...empty, [Resource.literals[i]!]: totals[i]! },
				})),
			})

			let next = seven(game)

			for (const id of ["A", "B", "C"]) {
				roundTrip(next)
				const turn = actingView(next).turn

				// An unexpected turn phase invalidates the fixture and must fail the test.
				if (turn.kind !== "discarding") throw new Error("discard")
				expect(turn.expected.seat).toBe(id)
				expect(actingView(next).phase).toMatchObject({ seat: "C" })

				const resource = first(
					Array.filter(Resource.literals, r => actingView(next).own.hand[r] > 0),
				)

				const attempt: TurnAttempt = {
					kind: "discard",
					expected: turn.expected,
					cards: { ...empty, [resource]: turn.required },
				}

				const before = next
				next = submit(next, attempt)
				expect(attemptTurn({ game: next, attempt }).kind).toBe("rejected")
				expect(before.seats).toEqual(
					Array.map(game.seats, s =>
						s.id < id ? first(Array.filter(next.seats, n => n.id === s.id)) : s,
					),
				)
			}

			expect(actingView(next).phase.kind).toBe("moving-robber")
			expect(next.seats[0]!.hand[Resource.literals[0]!]).toBe(10)
		})
	it("rejects malformed vectors at the exact schema boundary", () => {
		for (const cards of [
			{ ...empty, extra: 0 },
			{ brick: 0 },
			{ ...empty, ore: -1 },
			{ ...empty, ore: 0.5 },
			{ ...empty, ore: 20 },
		])
			expect(Result.isFailure(Schema.decodeUnknownResult(CardVector)(cards))).toBe(true)
	})
	it("locks victim across failure, retry and delayed effects; conserves bank", () => {
		const pending = pendingTheft()

		if (pending.progress.kind !== "running" || pending.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("pending")
		const request = pending.progress.activity.request
		const failed = accept(failTheft({ game: pending, request }))
		expect(failed.progress.turn).toEqual(pending.progress.turn)
		roundTrip(failed)
		const turn = projectDraw({ game: failed })

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (
			Option.isNone(turn) ||
			turn.value.kind !== "theft-failed" ||
			turn.value.recovery.kind !== "retry"
		)
			throw new Error("retry")
		const retry = submit(failed, turn.value.recovery.attempt)

		if (retry.progress.kind !== "running" || retry.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("pending")
		expect(retry.progress.activity.request.victim).toBe(request.victim)
		expect(resolveTheft({ game: retry, request, cardIndex: TheftIndex.make(0) }).kind).toBe(
			"rejected",
		)
		expect(failTheft({ game: retry, request }).kind).toBe("rejected")

		const done = accept(
			resolveTheft({
				game: retry,
				request: retry.progress.activity.request,
				cardIndex: TheftIndex.make(0),
			}),
		)

		expect(actingView(done).bank).toEqual(actingView(pending).bank)
		expect(actingView(done).phase).toEqual({
			kind: "actions",
			offer: Option.none(),
			seat: "C",
			dice: [3, 4],
		})
		expect(done.progress.turn).toEqual(pending.progress.turn)
		expect(done.board).toEqual(pending.board)
		roundTrip(done)
	})
	it("maps every card index by Resource order and rejects changed request fields", () => {
		const start = pendingTheft(38)

		if (start.progress.kind !== "running" || start.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("pending")
		const request = start.progress.activity.request
		const hand = first(Array.filter(start.seats, s => s.id === request.victim)).hand

		const cards = Array.flatMap(Resource.literals, r =>
			hand[r] === 0 ? [] : Array.replicate(r, hand[r]),
		)

		expect(request.cardCount).toBe(38)
		Array.forEach(cards, (resource, index) => {
			const done = accept(resolveTheft({ game: start, request, cardIndex: TheftIndex.make(index) }))
			expect(first(Array.filter(done.seats, s => s.id === "C")).hand[resource]).toBe(1)
		})

		for (const changed of [
			{ ...request, victim: "B" as const },
			{ ...request, cardCount: request.cardCount - 1 },
			{ ...request, expected: { ...request.expected, generation: 5 } },
		])
			expect(
				resolveTheft({ game: start, request: changed, cardIndex: TheftIndex.make(0) }).kind,
			).toBe("rejected")
		expect(
			resolveTheft({ game: start, request, cardIndex: TheftIndex.make(request.cardCount) }).kind,
		).toBe("rejected")
	})
	it("reserves N+8 and admits final retry success or explicit exhausted recovery", () => {
		for (const count of [3, 4] as const) {
			const base = initial(count)

			const tight = Game.make({
				...base,
				revision: GameRevision.make(Number.MAX_SAFE_INTEGER - count - 7),
			})

			const expected = {
				generation: tight.generation,
				revision: tight.revision,
				seat: "A" as const,
			}

			expect(attemptTurn({ game: tight, attempt: { kind: "roll", expected } }).kind).toBe(
				"rejected",
			)
			expect(
				actingView(
					seven(
						Game.make({
							...base,
							revision: GameRevision.make(Number.MAX_SAFE_INTEGER - count - 8),
						}),
					),
				).phase.kind,
			).toBe("moving-robber")
		}

		const pending = pendingTheft()

		if (pending.progress.kind !== "running" || pending.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("pending")

		const near = Game.make({
			...pending,
			revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 2),
			progress: {
				...pending.progress,
				activity: {
					...pending.progress.activity,
					request: {
						...pending.progress.activity.request,
						expected: {
							...pending.progress.activity.request.expected,
							revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 2),
						},
					},
				},
			},
		})

		if (near.progress.kind !== "running" || near.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("pending")
		const failed = accept(failTheft({ game: near, request: near.progress.activity.request }))
		expect(projectDraw({ game: failed })).toEqual(
			Option.some({ kind: "theft-failed", victim: "A", recovery: { kind: "restart-required" } }),
		)
		expect(actingView(failed).turn).toEqual({ kind: "none" })
		roundTrip(failed)
	})
})

it("finishes the exact N+8 longest path with all obligations and one failed draw", () => {
	for (const count of [3, 4] as const) {
		const base = initial(count)

		let game = Game.make({
			...base,
			revision: GameRevision.make(Number.MAX_SAFE_INTEGER - count - 8),
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "C", timing: { kind: "before-roll" }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			seats: Array.map(base.seats, (s, i) => ({
				...s,
				hand: { ...empty, [Resource.literals[i]!]: 8 },
			})),
		})

		game = seven(game)

		for (const seat of base.seats) {
			const turn = actingView(game).turn

			// An unexpected turn phase invalidates the fixture and must fail the test.
			if (turn.kind !== "discarding") throw new Error("discard")
			expect(turn.expected.seat).toBe(seat.id)

			for (const kind of ["roll", "end-turn"] as const)
				expect(attemptTurn({ game, attempt: { kind, expected: turn.expected } }).kind).toBe(
					"rejected",
				)
			const resource = first(Array.filter(Resource.literals, r => actingView(game).own.hand[r] > 0))

			for (const amount of [0, 3, 5, 9])
				expect(
					attemptTurn({
						game,
						attempt: {
							kind: "discard",
							expected: turn.expected,
							cards: { ...empty, [resource]: amount },
						},
					}).kind,
				).toBe("rejected")
			game = submit(game, {
				kind: "discard",
				expected: turn.expected,
				cards: { ...empty, [resource]: 4 },
			})
		}

		const moves = actingView(game).turn

		// Abort the test when the fixture does not reach the required state.
		if (moves.kind !== "moving-robber") throw new Error("moves")
		expect(moves.moves).toHaveLength(18)
		expect(
			attemptTurn({
				game,
				attempt: { ...first(moves.moves), target: { kind: "hex", hex: game.robber } },
			}).kind,
		).toBe("rejected")

		const move = first(
			Array.filter(moves.moves, m =>
				Array.some(
					game.buildings,
					b =>
						b.seat === "A" &&
						first(Array.filter(board.hexes, h => h.id === m.target.hex)).vertices.includes(
							b.vertex,
						),
				),
			),
		)

		game = submit(game, move)
		const victims = actingView(game).turn

		// An unexpected game phase invalidates the fixture and must fail the test.
		if (victims.kind !== "choosing-victim") throw new Error("victims")
		game = submit(game, first(Array.filter(victims.choices, a => a.victim === "A")))

		if (game.progress.kind !== "running" || game.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("pending")
		game = accept(failTheft({ game, request: game.progress.activity.request }))
		const recovery = projectDraw({ game })

		if (
			Option.isNone(recovery) ||
			recovery.value.kind !== "theft-failed" ||
			recovery.value.recovery.kind !== "retry"
		)
			// An unexpected game phase invalidates the fixture and must fail the test.
			throw new Error("retry")
		game = submit(game, recovery.value.recovery.attempt)

		if (game.progress.kind !== "running" || game.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("pending")
		const request = game.progress.activity.request
		const failed = accept(failTheft({ game, request }))
		expect(projectDraw({ game: failed })).toEqual(
			Option.some({
				kind: "theft-failed",
				victim: request.victim,
				recovery: { kind: "restart-required" },
			}),
		)
		expect(actingView(failed).turn).toEqual({ kind: "none" })
		roundTrip(failed)
		game = accept(resolveTheft({ game, request, cardIndex: TheftIndex.make(0) }))
		const actions = actingView(game).turn

		// Abort the test when the fixture does not reach the required state.
		if (actions.kind !== "actions") throw new Error("actions")
		expect(actions.builds).toEqual([])
		game = submit(game, actions.endTurn)
		expect(game.revision).toBe(Number.MAX_SAFE_INTEGER)
		roundTrip(game)
	}
})

it("projects deduplicated owners including cities and empty victims, and permits desert", () => {
	const base = initial(4)

	const game = Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "moving-robber", cause: "seven" },
		},
		buildings: Array.map(base.buildings, b => ({ ...b, kind: "city" })),
		seats: Array.map(base.seats, s => ({ ...s, hand: empty })),
	})

	const turn = actingView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "moving-robber") throw new Error("moves")

	for (const move of turn.moves) {
		const hex = first(Array.filter(board.hexes, h => h.id === move.target.hex))

		const owners = Array.filter(
			game.seats,
			s =>
				s.id !== "C" &&
				Array.some(game.buildings, b => b.seat === s.id && hex.vertices.includes(b.vertex)),
		)

		const moved = submit(game, move)
		expect(moved.board).toEqual(board)
		const choices = actingView(moved).turn

		if (owners.length === 0) expect(choices.kind).toBe("actions")
		else {
			// Abort the test when the fixture does not reach the required state.
			if (choices.kind !== "choosing-victim") throw new Error("victims")
			expect(Array.map(choices.choices, a => a.victim)).toEqual(Array.map(owners, s => s.id))

			for (const choice of choices.choices)
				expect(actingView(submit(moved, choice)).phase).toEqual({
					kind: "actions",
					offer: Option.none(),
					seat: "C",
					dice: [3, 4],
				})
		}
	}

	const other = first(turn.moves)
	const away = submit(game, other)

	const desertGame = Game.make({
		...away,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "moving-robber", cause: "seven" },
		},
	})

	const desert = actingView(desertGame).turn

	// Abort the test when the fixture does not reach the required state.
	if (desert.kind !== "moving-robber") throw new Error("moves")
	expect(Array.some(desert.moves, m => m.target.hex === board.robber)).toBe(true)
})

it("rejects corrupt seven snapshots equally through make and decode", () => {
	const base = initial(4)

	const rich = Game.make({
		...base,
		seats: Array.map(base.seats, s => ({
			...s,
			hand: { ...empty, brick: 2, lumber: 2, wool: 2, grain: 2 },
		})),
	})

	for (const progress of [
		{
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "discarding", queue: { actor: "B", remaining: ["A"] } },
		},
		{
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "discarding", queue: { actor: "A", remaining: ["A"] } },
		},
		{
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 3] }, actionCardUsed: false },
			activity: { kind: "discarding", queue: { actor: "A", remaining: [] } },
		},
		{
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: {
				kind: "theft-pending",
				request: { expected: { generation: 4, revision: 0, seat: "A" }, victim: "B", cardCount: 8 },
				cause: "seven",
			},
		},
	]) {
		expect(Result.isFailure(Schema.decodeUnknownResult(Game)({ ...rich, progress }))).toBe(true)
		const decodedPhase = Schema.decodeUnknownResult(GameProgress)(progress)

		if (Result.isSuccess(decodedPhase))
			expect(() => Game.make({ ...rich, progress: decodedPhase.success })).toThrow()
	}

	const emptyGame = Game.make({
		...base,
		seats: Array.map(base.seats, s => ({ ...s, hand: empty })),
	})

	expect(
		Result.isFailure(
			Schema.decodeResult(Game)({
				...emptyGame,
				progress: {
					kind: "running",
					remaining: standardDeck(),
					turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
					activity: { kind: "discarding", queue: { actor: "A", remaining: [] } },
				},
			}),
		),
	).toBe(true)
})

it("rejects a captured affordable build at MAX-1 while still admitting end turn", () => {
	const base = initial(3)

	const rich = Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
		seats: Array.map(base.seats, s => ({
			...s,
			hand: s.id === "A" ? { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5 } : empty,
		})),
	})

	const available = actingView(rich).turn

	// Abort the test when the fixture does not reach the required state.
	if (available.kind !== "actions") throw new Error("actions")
	const build = first(available.builds)
	const game = Game.make({ ...rich, revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 1) })
	const boundary = actingView(game).turn

	// Abort the test when the fixture does not reach the required state.
	if (boundary.kind !== "actions") throw new Error("boundary")
	expect(boundary.builds).toEqual([])
	expect(
		attemptTurn({
			game,
			attempt: { ...build, expected: { ...build.expected, revision: game.revision } },
		}),
	).toEqual({ kind: "rejected", reason: { kind: "revision-exhausted" } })
	expect(submit(game, boundary.endTurn).revision).toBe(Number.MAX_SAFE_INTEGER)
})
