import { Resource, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema } from "effect"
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
	projectFor,
	GameRevision,
	TradeTerms,
	attemptTurn,
	type SeatId,
	type TurnAttempt,
	type TurnResult,
} from "./index"
import { actingView } from "./view-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const zero = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

const terms = { give: { ...zero, brick: 2, wool: 1 }, receive: { ...zero, ore: 2, grain: 1 } }

const accepted = (result: TurnResult) => {
	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

const fixture = (count: 3 | 4 = 3) => {
	let setup = createSetup({ board, seatCount: count, generation: 0 })

	for (;;) {
		const progress = projectSetup(setup).progress

		if (progress.kind === "complete") break

		const result = attemptPlacement({
			setup,
			attempt: {
				expected: progress.expected,
				seat: progress.seat,
				placement:
					progress.kind === "road"
						? { kind: "road", edge: progress.legalEdges[0]! }
						: { kind: "settlement", vertex: progress.legalVertices[0]! },
			},
		})

		// A rejected fixture action must abort the test.
		if (result.kind === "rejected") throw new Error(result.reason.kind)
		setup = result.setup
	}

	// Abort the fixture if completed setup cannot start a game.
	const base = startGame({ setup }).pipe(Result.getOrThrow, initializeFixtureDeck)

	return Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
		seats: Array.map(base.seats, seat => ({
			...seat,
			hand: { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 },
		})),
	})
}

const token = (game: Game, seat: SeatId = "A") => ({
	generation: game.generation,
	revision: game.revision,
	seat,
})

const proposal = (game: Game, from: SeatId = "A", to: SeatId = "B"): TurnAttempt => ({
	kind: "propose-trade",
	expected: token(game, from),
	to,
	terms,
})

const offered = (game: Game) => {
	const phase = actingView(game).phase

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (phase.kind !== "actions" || Option.isNone(phase.offer)) throw new Error("Expected offer")
	const offer = phase.offer.value
	const response = projectFor({ game, viewer: offer.to }).turn
	const proposer = projectFor({ game, viewer: offer.from }).turn

	// Each participant must hold its own response capability.
	if (response.kind !== "responding" || proposer.kind !== "offering")
		throw new Error("Expected participant capabilities")

	return { ...response, offer, closes: [proposer.close, response.close] }
}

const reject = (game: Game, attempt: TurnAttempt, kind: string) => {
	const before = Schema.encodeSync(Game)(game)
	expect(attemptTurn({ game, attempt })).toEqual({ kind: "rejected", reason: { kind } })
	expect(Schema.encodeSync(Game)(game)).toEqual(before)
}

describe("bilateral negotiation", () => {
	it("supports both active orientations for three and four seats with atomic multi-resource payments", () => {
		for (const count of [3, 4] as const)
			for (const from of ["A", "B"] as const) {
				const game = fixture(count)
				const to = from === "A" ? "B" : "A"
				const open = accepted(attemptTurn({ game, attempt: proposal(game, from, to) }))
				expect(open.seats).toEqual(game.seats)
				expect(open.revision).toBe(game.revision + 1)
				const view = actingView(open)
				expect(Schema.decodeSync(Game)(Schema.encodeSync(Game)(open))).toEqual(open)
				expect(Schema.decodeSync(PlayerView)(Schema.encodeSync(PlayerView)(view))).toEqual(view)
				const turn = offered(open)
				expect("endTurn" in turn).toBe(false)
				expect("builds" in turn).toBe(false)

				for (const close of turn.closes)
					expect(accepted(attemptTurn({ game: open, attempt: close })).seats).toEqual(game.seats)
				// Abort the test if the fixture offer lacks the required response.
				const attempt = Option.getOrThrow(turn.accept)
				const paid = accepted(attemptTurn({ game: open, attempt }))
				expect(actingView(paid).bank).toEqual(view.bank)

				for (const seat of paid.seats)
					for (const resource of Resource.literals) {
						const delta =
							seat.id === from
								? terms.receive[resource] - terms.give[resource]
								: seat.id === to
									? terms.give[resource] - terms.receive[resource]
									: 0

						expect(seat.hand[resource]).toBe(3 + delta)
					}

				expect(actingView(paid).phase).toEqual(actingView(game).phase)
				reject(paid, attempt, "stale-token")
			}
	})
	it("enforces participant and action-specific response rights and blocks every ordinary action", () => {
		const game = fixture()

		for (const [from, to] of [
			["A", "A"],
			["B", "C"],
			["A", "D"],
		] as const)
			reject(game, proposal(game, from, to), "invalid-participant")
		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))

		for (const kind of ["accept-trade", "counter-trade", "close-trade"] as const) {
			reject(open, { kind, expected: token(open, "C"), terms }, "wrong-seat")
		}

		reject(open, { kind: "accept-trade", expected: token(open) }, "wrong-seat")
		const ordinary = actingView(game).turn

		// Abort the test when the fixture does not reach the required state.
		if (ordinary.kind !== "actions") throw new Error("actions")

		for (const attempt of [ordinary.endTurn, ...ordinary.maritime, ...ordinary.builds])
			reject(open, { ...attempt, expected: token(open) }, "negotiation-busy")
		reject(open, proposal(open), "negotiation-busy")
		reject(game, { kind: "end-turn", expected: token(game, "B") }, "wrong-seat")
	})
	it("allows unaffordable requests and safe close but rejects unfunded proposers and invalid terms", () => {
		const base = fixture()

		const game = Game.make({
			...base,
			seats: Array.map(base.seats, seat => (seat.id === "B" ? { ...seat, hand: zero } : seat)),
		})

		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))
		expect(offered(open).accept).toEqual(Option.none())
		expect(offered(open).rejection).toEqual(Option.some({ kind: "unaffordable" }))

		for (const attempt of offered(open).closes)
			expect(accepted(attemptTurn({ game: open, attempt })).seats).toEqual(game.seats)
		reject(game, proposal(game, "B", "A"), "unaffordable")

		for (const bad of [
			{ give: zero, receive: terms.receive },
			{ give: terms.give, receive: terms.give },
		])
			reject(
				game,
				{ kind: "propose-trade", expected: token(game), to: "B", terms: bad },
				"invalid-trade",
			)

		for (const give of [
			{ brick: 1 },
			{ ...zero, extra: 1 },
			{ ...zero, brick: -1 },
			{ ...zero, brick: 0.5 },
			{ ...zero, brick: 20 },
		])
			expect(
				Result.isFailure(Schema.decodeUnknownResult(TradeTerms)({ give, receive: terms.receive })),
			).toBe(true)
	})
	it("reverses counter roles and rejects old accept, close, counter and cross-generation attempts", () => {
		const base = fixture()
		const open = accepted(attemptTurn({ game: base, attempt: proposal(base) }))
		const old = offered(open)

		const counter: TurnAttempt = {
			kind: "counter-trade",
			// Abort the test if the fixture offer lacks the required response.
			expected: Option.getOrThrow(old.counter),
			terms: { give: terms.receive, receive: terms.give },
		}

		const replaced = accepted(attemptTurn({ game: open, attempt: counter }))
		expect(offered(replaced).offer).toEqual({
			from: "B",
			to: "A",
			terms: { give: terms.receive, receive: terms.give },
		})
		expect(replaced.seats).toEqual(base.seats)

		// Abort the test if the fixture offer lacks the required response.
		for (const attempt of [Option.getOrThrow(old.accept), ...old.closes, counter])
			reject(replaced, attempt, "stale-token")
		reject(replaced, { kind: "accept-trade", expected: token(replaced, "B") }, "wrong-seat")
		reject(
			replaced,
			{ kind: "accept-trade", expected: { ...token(replaced), generation: 1 } },
			"stale-token",
		)
		// Abort the test if the fixture offer lacks the required response.
		accepted(attemptTurn({ game: replaced, attempt: Option.getOrThrow(offered(replaced).accept) }))
	})
	it("reserves close and end capacity at the revision boundary and rejects corrupt snapshots", () => {
		const base = fixture()
		const game = Game.make({ ...base, revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 3) })
		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))
		expect(offered(open).counter).toEqual(Option.none())
		reject(open, { kind: "counter-trade", expected: token(open, "B"), terms }, "revision-exhausted")

		// Abort the test if the fixture offer lacks the required response.
		for (const attempt of [...offered(open).closes, Option.getOrThrow(offered(open).accept)]) {
			const closed = accepted(attemptTurn({ game: open, attempt }))
			const turn = actingView(closed).turn

			// An unexpected turn phase invalidates the fixture and must fail the test.
			if (turn.kind !== "actions") throw new Error("actions")
			expect(accepted(attemptTurn({ game: closed, attempt: turn.endTurn })).revision).toBe(
				Number.MAX_SAFE_INTEGER,
			)
		}

		const enough = Game.make({ ...base, revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 4) })
		const first = accepted(attemptTurn({ game: enough, attempt: proposal(enough) }))
		accepted(
			attemptTurn({
				game: first,
				attempt: {
					kind: "counter-trade",
					// Abort the test if the fixture offer lacks the required response.
					expected: Option.getOrThrow(offered(first).counter),
					terms,
				},
			}),
		)

		for (const offer of [
			{ from: "B", to: "C", terms },
			{ from: "A", to: "A", terms },
			{ from: "A", to: "B", terms: { give: zero, receive: zero } },
		])
			expect(
				Result.isFailure(
					Schema.decodeUnknownResult(Game)({
						...base,
						progress: {
							kind: "running",
							remaining: standardDeck(),
							turn: game.progress.turn,
							activity: { kind: "ready", offer: Option.some(offer) },
						},
					}),
				),
			).toBe(true)
	})
})
