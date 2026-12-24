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
	projectFor,
	projectSetup,
	resolveRoll,
	resolveTheft,
	startGame,
	SetupGeneration,
	TheftIndex,
	type SeatId,
	type TurnAttempt,
	type TurnResult,
} from "./index"
import { actingView } from "./view-fixture"

type DiscardWindowCase = {
	readonly count: 3 | 4
	readonly totals: readonly number[]
	readonly owing: readonly SeatId[]
}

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
		if (p.kind === "complete")
			return startGame({ setup }).pipe(Result.getOrThrow, initializeFixtureDeck)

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

/** The seats with a building on a hex, other than one. */
const othersOn = (game: Game, hex: string, mover: SeatId) => {
	const { vertices } = first(Array.filter(game.board.hexes, h => h.id === hex))

	return Array.map(
		Array.filter(
			game.seats,
			s =>
				s.id !== mover &&
				Array.some(game.buildings, b => b.seat === s.id && vertices.includes(b.vertex)),
		),
		s => s.id,
	)
}

/** Seat C is to move the robber, and each seat holds `cards[i]` brick. */
const movingRobber = (count: 3 | 4, cards: readonly number[]) => {
	const base = initial(count)

	return Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "moving-robber", cause: "seven" },
		},
		// Two buildings of a seat on one hex are still one victim, and cities count as settlements do.
		buildings: Array.map(base.buildings, b => ({ ...b, kind: "city" })),
		seats: Array.map(base.seats, (s, i) => ({ ...s, hand: { ...empty, brick: cards[i] ?? 0 } })),
	})
}

const robberMoves = (game: Game) => {
	const turn = actingView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "moving-robber") throw new Error("moves")

	return turn.moves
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

	// Only A holds cards, so the move robs A at once.
	return submit(game, move)
}

const permutations = <T>(items: readonly T[]): ReadonlyArray<readonly T[]> =>
	items.length <= 1
		? [items]
		: Array.flatMap(items, (item, index) =>
				Array.map(permutations([...items.slice(0, index), ...items.slice(index + 1)]), rest => [
					item,
					...rest,
				]),
			)

/** Seat C rolls a seven; seat i holds `totals[i]` cards of `Resource.literals[i]`. */
const windowFor = (count: 3 | 4, totals: readonly number[]) => {
	const base = initial(count)

	return seven(
		Game.make({
			...base,
			progress: {
				kind: "running",
				remaining: standardDeck(),
				turn: { seat: "C", timing: { kind: "before-roll" }, actionCardUsed: false },
				activity: { kind: "ready", offer: Option.none() },
			},
			seats: Array.map(base.seats, (s, i) => ({
				...s,
				// Fixture totals cover every seat index.
				hand: { ...empty, [Resource.literals[i]!]: totals[i]! },
			})),
		}),
	)
}

const seatOf = (game: Game, id: SeatId) => first(Array.filter(game.seats, s => s.id === id))

/** Every seat sees each seat's true hand count. */
const conserved = (game: Game) => {
	for (const seat of game.seats)
		expect(Array.map(projectFor({ game, viewer: seat.id }).seats, s => s.handCount)).toEqual(
			Array.map(game.seats, s => total(s.hand)),
		)
}

const total = (hand: CardVector) => Array.reduce(Resource.literals, 0, (sum, r) => sum + hand[r])

const discardOf = (game: Game, id: SeatId) => {
	const turn = projectFor({ game, viewer: id }).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "discarding") throw new Error(`discard ${id}`)
	const resource = first(Array.filter(Resource.literals, r => seatOf(game, id).hand[r] > 0))

	return {
		turn,
		attempt: {
			kind: "discard",
			expected: turn.expected,
			cards: { ...empty, [resource]: turn.required },
		} satisfies TurnAttempt,
	}
}

const windows: ReadonlyArray<DiscardWindowCase> = [
	{ count: 3, totals: [9, 7, 12], owing: ["A", "C"] },
	{ count: 3, totals: [19, 8, 9], owing: ["A", "B", "C"] },
	{ count: 4, totals: [7, 10, 3, 8], owing: ["B", "D"] },
	{ count: 4, totals: [19, 8, 5, 11], owing: ["A", "B", "D"] },
	{ count: 4, totals: [8, 9, 10, 11], owing: ["A", "B", "C", "D"] },
]

describe("seven resolution", () => {
	for (const count of [3, 4] as const)
		it(`${count} seats discard at once in every order with roller C`, () => {
			for (const scenario of Array.filter(windows, w => w.count === count)) {
				const opened = windowFor(scenario.count, scenario.totals)

				for (const order of permutations(scenario.owing)) {
					// Every token is captured before anyone discards; later seats must not go stale.
					const captured = Array.map(order, id => ({ id, ...discardOf(opened, id) }))

					for (const { turn } of captured) {
						expect(turn.expected.revision).toBe(opened.revision)
						expect(turn.expected.generation).toBe(opened.generation)
					}

					for (const seat of opened.seats)
						if (!scenario.owing.includes(seat.id))
							expect(projectFor({ game: opened, viewer: seat.id }).turn).toEqual({ kind: "none" })
					let game = opened

					for (const [index, { id, turn, attempt }] of captured.entries()) {
						roundTrip(game)
						const before = game
						game = submit(game, attempt)
						conserved(game)
						const done = Array.map(order.slice(0, index + 1), id => id)
						const left = Array.filter(scenario.owing, id => !done.includes(id))
						const phase = projectFor({ game, viewer: "C" }).phase

						// The discarding seat lost half its cards, rounded down; every other hand count is unchanged.
						for (const seat of game.seats)
							expect(total(seat.hand)).toBe(
								total(seatOf(before, seat.id).hand) - (seat.id === id ? turn.required : 0),
							)
						expect(turn.required).toBe(Math.floor(total(seatOf(opened, id).hand) / 2))

						if (Array.isReadonlyArrayNonEmpty(left)) {
							expect(phase).toEqual({ kind: "discarding", seat: "C", dice: [3, 4], owing: left })
							expect(attemptTurn({ game, attempt })).toEqual({
								kind: "rejected",
								reason: { kind: "wrong-seat" },
							})

							for (const seat of game.seats) {
								const view = projectFor({ game, viewer: seat.id })
								expect(view.phase).toEqual(phase)

								if (left.includes(seat.id))
									expect(view.turn).toEqual(
										first(Array.filter(captured, c => c.id === seat.id)).turn,
									)
								else expect(view.turn).toEqual({ kind: "none" })
							}
						} else {
							expect(phase.kind).toBe("moving-robber")
							expect(projectFor({ game, viewer: "C" }).turn.kind).toBe("moving-robber")
							expect(attemptTurn({ game, attempt })).toEqual({
								kind: "rejected",
								reason: { kind: "stale-token" },
							})
						}
					}

					expect(game.revision).toBe(opened.revision + scenario.owing.length)
					roundTrip(game)
				}
			}
		})
	it("rejects stale, duplicate, non-owing, wrong-count and closed-window discards", () => {
		const opened = windowFor(4, [19, 8, 5, 11])
		const a = discardOf(opened, "A")
		const b = discardOf(opened, "B")
		const d = discardOf(opened, "D")

		const reject = (game: Game, attempt: TurnAttempt) => {
			const result = attemptTurn({ game, attempt })

			return result.kind === "rejected" ? result.reason.kind : "accepted"
		}

		// Seat C rolled and owes nothing: no view, and a forged token is refused.
		expect(projectFor({ game: opened, viewer: "C" }).turn).toEqual({ kind: "none" })
		expect(reject(opened, { ...b.attempt, expected: { ...b.attempt.expected, seat: "C" } })).toBe(
			"wrong-seat",
		)

		// The roller cannot move the robber or end the turn while discards are owed.
		for (const kind of ["end-turn", "roll"] as const)
			expect(
				reject(opened, {
					kind,
					expected: { generation: opened.generation, revision: opened.revision, seat: "C" },
				}),
			).toBe("wrong-phase")
		const hex = first(Array.filter(opened.board.hexes, h => h.id !== opened.robber)).id
		expect(
			reject(opened, {
				kind: "move-robber",
				expected: { generation: opened.generation, revision: opened.revision, seat: "C" },
				target: { kind: "hex", hex },
			}),
		).toBe("wrong-phase")

		// Wrong counts and cards the seat does not hold.
		for (const cards of [
			{ ...empty, lumber: 8 },
			{ ...empty, lumber: 10 },
			{ ...empty, wool: 9 },
			{ ...empty, lumber: 0 },
		])
			expect(reject(opened, { ...a.attempt, cards })).toBe("invalid-discard")

		const afterD = submit(opened, d.attempt)
		// Seat D discarded; its own captured attempt is a duplicate.
		expect(reject(afterD, d.attempt)).toBe("wrong-seat")
		// A token built from the current revision, not the window's, is stale.
		expect(
			reject(afterD, {
				...b.attempt,
				expected: { ...b.attempt.expected, revision: afterD.revision },
			}),
		).toBe("stale-token")
		expect(
			reject(afterD, {
				...b.attempt,
				expected: { ...b.attempt.expected, generation: SetupGeneration.make(5) },
			}),
		).toBe("stale-token")
		// Seat B cannot discard seat A's cards, which it does not hold.
		expect(reject(afterD, { ...b.attempt, cards: a.attempt.cards })).toBe("invalid-discard")

		const afterB = submit(afterD, b.attempt)
		expect(projectFor({ game: afterB, viewer: "A" }).phase).toMatchObject({ owing: ["A"] })
		const closed = submit(afterB, a.attempt)
		expect(projectFor({ game: closed, viewer: "C" }).phase.kind).toBe("moving-robber")

		// After the window closes every captured discard is stale.
		for (const { attempt } of [a, b, d]) expect(reject(closed, attempt)).toBe("stale-token")

		// Each owing seat kept the other half of its hand.
		expect(Array.map(closed.seats, s => total(s.hand))).toEqual([10, 4, 5, 6])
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
		expect(
			attemptTurn({
				game,
				attempt: { ...first(moves.moves), target: { kind: "hex", hex: game.robber } },
			}).kind,
		).toBe("rejected")

		// Every hand still holds cards, so a hex beside A and another opponent asks whom to rob.
		const move = first(
			Array.filter(moves.moves, m => {
				const others = othersOn(game, m.target.hex, "C")

				return others.includes("A") && others.length > 1
			}),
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

it("lets the robber go to any other hex, desert included, but not where only its mover has built", () => {
	let own = 0
	let shared = 0
	let desert = false

	for (const count of [3, 4] as const) {
		const start = movingRobber(count, [1, 1, 1, 1])

		for (const robber of [board.robber, first(robberMoves(start)).target.hex]) {
			const game = Game.make({ ...start, robber })
			const offered = Array.map(robberMoves(game), move => move.target.hex)

			const refused = Array.filter(board.hexes, hex => {
				const own = Array.some(
					game.buildings,
					b => b.seat === "C" && hex.vertices.includes(b.vertex),
				)

				return hex.id === robber || (own && othersOn(game, hex.id, "C").length === 0)
			})

			own += refused.length - 1
			shared += Array.filter(
				board.hexes,
				hex =>
					offered.includes(hex.id) &&
					Array.some(game.buildings, b => b.seat === "C" && hex.vertices.includes(b.vertex)),
			).length
			expect([...offered, ...Array.map(refused, hex => hex.id)].sort()).toEqual(
				Array.map(board.hexes, hex => hex.id).sort(),
			)
			desert ||= offered.includes(board.robber)

			for (const { id: hex } of refused)
				expect(
					attemptTurn({
						game,
						attempt: { ...first(robberMoves(game)), target: { kind: "hex", hex } },
					}),
				).toEqual({ kind: "rejected", reason: { kind: "invalid-hex" } })
		}
	}

	// The fixtures cover a hex of C's alone, and one it shares with an opponent.
	expect(own).toBeGreaterThan(0)
	expect(shared).toBeGreaterThan(0)
	expect(desert).toBe(true)
})

it("robs the only opponent there with cards at once, asks between several, and robs nobody without cards", () => {
	const seen = new Set<string>()

	for (const cards of [
		[1, 1, 1, 1],
		[0, 1, 1, 1],
		[1, 0, 1, 0],
		[0, 0, 1, 0],
	]) {
		const game = movingRobber(4, cards)

		for (const move of robberMoves(game)) {
			const owners = othersOn(game, move.target.hex, "C")
			const robbable = Array.filter(owners, id => total(seatOf(game, id).hand) > 0)
			const moved = submit(game, move)

			expect(moved.board).toEqual(board)
			roundTrip(moved)
			seen.add(`${Math.min(owners.length, 2)} there, ${Math.min(robbable.length, 2)} with cards`)

			if (moved.progress.kind !== "running") throw new Error("running")
			const { activity } = moved.progress

			if (robbable.length === 0) expect(activity).toEqual({ kind: "ready", offer: Option.none() })
			else if (robbable.length === 1)
				expect(activity).toMatchObject({
					kind: "theft-pending",
					cause: "seven",
					request: { victim: robbable[0], cardCount: 1, expected: { revision: moved.revision } },
				})
			else {
				const { turn } = actingView(moved)

				// Abort the test when the fixture does not reach the required state.
				if (turn.kind !== "choosing-victim") throw new Error("victims")
				expect(Array.map(turn.choices, a => a.victim)).toEqual(robbable)

				for (const choice of turn.choices)
					expect(submit(moved, choice).progress).toMatchObject({
						activity: { kind: "theft-pending", request: { victim: choice.victim } },
					})

				for (const victim of Array.filter(
					["A", "B", "C", "D"] as const,
					id => !robbable.includes(id),
				))
					expect(attemptTurn({ game: moved, attempt: { ...first(turn.choices), victim } })).toEqual(
						{
							kind: "rejected",
							reason: { kind: "invalid-victim" },
						},
					)
			}
		}
	}

	expect([...seen].sort()).toEqual([
		"0 there, 0 with cards",
		"1 there, 0 with cards",
		"1 there, 1 with cards",
		"2 there, 0 with cards",
		"2 there, 1 with cards",
		"2 there, 2 with cards",
	])
})

it("rejects corrupt seven snapshots equally through make and decode", () => {
	const base = initial(4)

	const rich = Game.make({
		...base,
		revision: GameRevision.make(10),
		seats: Array.map(base.seats, s => ({
			...s,
			hand: { ...empty, brick: 2, lumber: 2, wool: 2, grain: 2 },
		})),
	})

	const discarding = (
		opened: number,
		owing: readonly SeatId[],
		dice: readonly [3, 4] | readonly [3, 3] = [3, 4],
	) => ({
		kind: "running",
		remaining: standardDeck(),
		turn: { seat: "C", timing: { kind: "after-roll", dice }, actionCardUsed: false },
		activity: { kind: "discarding", window: { opened, owing } },
	})

	// The fixture itself is a valid window; each case below breaks one rule.
	expect(
		Result.isSuccess(
			Schema.decodeUnknownResult(Game)({ ...rich, progress: discarding(9, ["A", "B"]) }),
		),
	).toBe(true)

	for (const progress of [
		discarding(10, ["B", "A"]),
		discarding(10, ["A", "A"]),
		discarding(10, []),
		discarding(10, ["A"], [3, 3]),
		discarding(11, ["A"]),
		discarding(6, ["A"]),
		{
			...discarding(10, ["A"]),
			activity: { kind: "discarding", queue: { actor: "A", remaining: [] } },
		},
		{
			...discarding(10, ["A"]),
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
			Schema.decodeUnknownResult(Game)({
				...emptyGame,
				progress: discarding(emptyGame.revision, ["A"]),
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
