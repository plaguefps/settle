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

const altTerms = { give: { ...zero, lumber: 1 }, receive: { ...zero, grain: 2 } }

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

const token = (game: Game, seat: SeatId = "A", revision: GameRevision = game.revision) => ({
	generation: game.generation,
	revision,
	seat,
})

const proposal = (
	game: Game,
	from: SeatId = "A",
	offerTerms: TradeTerms = terms,
	revision: GameRevision = game.revision,
): TurnAttempt => ({
	kind: "propose-trade",
	expected: token(game, from, revision),
	terms: offerTerms,
})

const openOfferOf = (game: Game) => {
	const phase = projectFor({ game, viewer: game.progress.turn.seat }).phase

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (phase.kind !== "actions" || Option.isNone(phase.offer)) throw new Error("Expected offer")

	return phase.offer.value
}

const offeringView = (game: Game) => {
	const offer = openOfferOf(game)
	const turn = projectFor({ game, viewer: offer.from }).turn

	// The offeror must hold offering capabilities while an offer is open.
	if (turn.kind !== "offering") throw new Error("Expected offering turn")

	return { offer, turn }
}

const respondingView = (game: Game, seat: SeatId) => {
	const offer = openOfferOf(game)
	const turn = projectFor({ game, viewer: seat }).turn

	// Each non-offeror seat must hold responding capabilities while an offer is open.
	if (turn.kind !== "responding") throw new Error("Expected responding turn")

	return { offer, turn }
}

const reject = (game: Game, attempt: TurnAttempt, kind: string) => {
	const before = Schema.encodeSync(Game)(game)
	expect(attemptTurn({ game, attempt })).toEqual({ kind: "rejected", reason: { kind } })
	expect(Schema.encodeSync(Game)(game)).toEqual(before)
}

describe("open-table negotiation", () => {
	it("supports open-table offers, acceptance, and atomic multi-resource payments for three and four seats", () => {
		for (const count of [3, 4] as const) {
			const game = fixture(count)

			const others = Array.filter(
				Array.map(game.seats, seat => seat.id),
				seat => seat !== "A",
			)

			for (const other of others)
				expect(projectFor({ game, viewer: other }).turn).toEqual({ kind: "none" })

			const open = accepted(attemptTurn({ game, attempt: proposal(game) }))
			expect(open.seats).toEqual(game.seats)
			expect(open.revision).toBe(game.revision + 1)

			const view = projectFor({ game: open, viewer: "A" })
			expect(Schema.decodeSync(Game)(Schema.encodeSync(Game)(open))).toEqual(open)
			expect(Schema.decodeSync(PlayerView)(Schema.encodeSync(PlayerView)(view))).toEqual(view)

			const { offer, turn: offerorTurn } = offeringView(open)
			expect(offer.from).toBe("A")
			expect(offer.openedRevision).toBe(open.revision)
			expect(offer.responses).toEqual(
				Array.map(others, seat => ({ seat, response: { kind: "pending" } })),
			)
			expect(offerorTurn.confirmations).toEqual([])
			expect("endTurn" in offerorTurn).toBe(false)
			expect("builds" in offerorTurn).toBe(false)

			expect(accepted(attemptTurn({ game: open, attempt: offerorTurn.close })).seats).toEqual(
				game.seats,
			)

			const partner = others[count - 2]!
			const respondent = respondingView(open, partner).turn
			expect(respondent.current).toEqual({ kind: "pending" })
			const acceptAttempt = Option.getOrThrow(respondent.accept)
			const agreed = accepted(attemptTurn({ game: open, attempt: acceptAttempt }))
			expect(agreed.seats).toEqual(game.seats)
			expect(openOfferOf(agreed).openedRevision).toBe(offer.openedRevision)

			const confirm = Option.getOrThrow(Array.head(offeringView(agreed).turn.confirmations))
			expect(confirm).toEqual({
				kind: "confirm-trade",
				expected: token(open, "A", offer.openedRevision),
				partner,
				terms,
			})

			const paid = accepted(attemptTurn({ game: agreed, attempt: confirm }))
			expect(projectFor({ game: paid, viewer: "A" }).bank).toEqual(view.bank)

			for (const seat of paid.seats)
				for (const resource of Resource.literals) {
					const delta =
						seat.id === "A"
							? terms.receive[resource] - terms.give[resource]
							: seat.id === partner
								? terms.give[resource] - terms.receive[resource]
								: 0

					expect(seat.hand[resource]).toBe(3 + delta)
				}

			expect(projectFor({ game: paid, viewer: "A" }).phase).toEqual(
				projectFor({ game, viewer: "A" }).phase,
			)
			reject(paid, confirm, "stale-token")
			reject(paid, acceptAttempt, "stale-token")
		}
	})

	it("allows simultaneous responses, response changes, counters in offeror orientation, and auto-close on all-decline", () => {
		const game = fixture(4)
		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))
		const opened = openOfferOf(open).openedRevision

		// B, C, and D all capture tokens from `open` simultaneously.
		const bAccept = Option.getOrThrow(respondingView(open, "B").turn.accept)
		const cDecline = respondingView(open, "C").turn.decline
		const dCounterToken = Option.getOrThrow(respondingView(open, "D").turn.counter)

		const afterB = accepted(attemptTurn({ game: open, attempt: bAccept }))
		// C's and D's captured tokens remain valid after B responds.
		const afterC = accepted(attemptTurn({ game: afterB, attempt: cDecline }))

		const afterD = accepted(
			attemptTurn({
				game: afterC,
				attempt: {
					kind: "respond-trade",
					expected: dCounterToken,
					response: { kind: "countered", terms: altTerms },
				},
			}),
		)

		expect(openOfferOf(afterD).openedRevision).toBe(opened)
		expect(openOfferOf(afterD).responses).toEqual([
			{ seat: "B", response: { kind: "accepted" } },
			{ seat: "C", response: { kind: "declined" } },
			{ seat: "D", response: { kind: "countered", terms: altTerms } },
		])

		// A can confirm either B (at original terms) or D (at counter terms).
		const confirmations = offeringView(afterD).turn.confirmations
		expect(confirmations).toHaveLength(2)

		// Confirming D transfers cards in A's orientation: A gives `altTerms.give`, D gives `altTerms.receive`.
		const confirmedD = accepted(attemptTurn({ game: afterD, attempt: confirmations[1]! }))

		for (const seat of confirmedD.seats)
			for (const resource of Resource.literals) {
				const delta =
					seat.id === "A"
						? altTerms.receive[resource] - altTerms.give[resource]
						: seat.id === "D"
							? altTerms.give[resource] - altTerms.receive[resource]
							: 0

				expect(seat.hand[resource]).toBe(3 + delta)
			}

		// B and D can change their responses to decline; the last decline auto-closes the offer.
		const bDeclined = accepted(
			attemptTurn({ game: afterD, attempt: respondingView(afterD, "B").turn.decline }),
		)

		expect(openOfferOf(bDeclined).responses[0]).toEqual({
			seat: "B",
			response: { kind: "declined" },
		})

		const allDeclined = accepted(
			attemptTurn({ game: bDeclined, attempt: respondingView(bDeclined, "D").turn.decline }),
		)

		expect(allDeclined.seats).toEqual(game.seats)
		expect(projectFor({ game: allDeclined, viewer: "A" }).phase).toEqual(
			projectFor({ game, viewer: "A" }).phase,
		)
	})

	it("protects against bait-and-switch on confirm and replaces offers atomically", () => {
		const game = fixture(3)
		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))
		const opened = openOfferOf(open).openedRevision

		// Pending seat cannot be confirmed.
		reject(
			open,
			{ kind: "confirm-trade", expected: token(open, "A", opened), partner: "B", terms },
			"stale-token",
		)

		const bAccept = Option.getOrThrow(respondingView(open, "B").turn.accept)
		const agreed = accepted(attemptTurn({ game: open, attempt: bAccept }))
		const capturedConfirm = Option.getOrThrow(Array.head(offeringView(agreed).turn.confirmations))

		// Wrong terms against an accepted seat are rejected.
		reject(
			agreed,
			{ kind: "confirm-trade", expected: token(open, "A", opened), partner: "B", terms: altTerms },
			"stale-token",
		)

		// If B switches to a counter before A confirms, A's captured confirm for the old terms is rejected.
		const countered = accepted(
			attemptTurn({
				game: agreed,
				attempt: {
					kind: "respond-trade",
					expected: Option.getOrThrow(respondingView(agreed, "B").turn.counter),
					response: { kind: "countered", terms: altTerms },
				},
			}),
		)

		reject(countered, capturedConfirm, "stale-token")

		// If B switches to declined, confirm is rejected.
		const declined = accepted(
			attemptTurn({ game: countered, attempt: respondingView(countered, "B").turn.decline }),
		)

		reject(declined, capturedConfirm, "stale-token")
		reject(
			declined,
			{ kind: "confirm-trade", expected: token(open, "A", opened), partner: "B", terms: altTerms },
			"stale-token",
		)

		// Offeror replaces the open offer using `openedRevision` even after B responded.
		const replaceToken = Option.getOrThrow(offeringView(countered).turn.replace)
		expect(replaceToken.revision).toBe(opened)

		const replaced = accepted(
			attemptTurn({
				game: countered,
				attempt: { kind: "propose-trade", expected: replaceToken, terms: altTerms },
			}),
		)

		const nextOffer = openOfferOf(replaced)
		expect(nextOffer.openedRevision).toBe(replaced.revision)
		expect(nextOffer.openedRevision).toBeGreaterThan(opened)
		expect(nextOffer.terms).toEqual(altTerms)
		expect(nextOffer.responses).toEqual([
			{ seat: "B", response: { kind: "pending" } },
			{ seat: "C", response: { kind: "pending" } },
		])
		expect(replaced.seats).toEqual(game.seats)

		// Every token captured from the previous offer is now stale.
		reject(replaced, bAccept, "stale-token")
		reject(replaced, offeringView(open).turn.close, "stale-token")
		reject(replaced, capturedConfirm, "stale-token")
		reject(
			replaced,
			{
				kind: "close-trade",
				expected: { ...token(replaced, "A", nextOffer.openedRevision), generation: 1 },
			},
			"stale-token",
		)
	})

	it("enforces role permissions and blocks every ordinary action while an offer is open", () => {
		const game = fixture(3)

		// Non-active seat cannot open an offer.
		reject(game, proposal(game, "B"), "wrong-seat")

		// No active negotiation rejects respond, confirm, close.
		reject(
			game,
			{ kind: "respond-trade", expected: token(game, "B"), response: { kind: "declined" } },
			"no-active-negotiation",
		)
		reject(
			game,
			{ kind: "confirm-trade", expected: token(game, "A"), partner: "B", terms },
			"no-active-negotiation",
		)
		reject(game, { kind: "close-trade", expected: token(game, "A") }, "no-active-negotiation")

		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))
		const opened = openOfferOf(open).openedRevision

		// Offeror cannot respond; non-offeror cannot replace, confirm, or close.
		reject(
			open,
			{ kind: "respond-trade", expected: token(open, "A", opened), response: { kind: "accepted" } },
			"wrong-seat",
		)
		reject(open, proposal(open, "B", altTerms, opened), "wrong-seat")
		reject(
			open,
			{ kind: "confirm-trade", expected: token(open, "B", opened), partner: "C", terms },
			"wrong-seat",
		)
		reject(open, { kind: "close-trade", expected: token(open, "B", opened) }, "wrong-seat")

		// Invalid confirm partner (self or unseated).
		reject(
			open,
			{ kind: "confirm-trade", expected: token(open, "A", opened), partner: "A", terms },
			"invalid-participant",
		)
		reject(
			open,
			{ kind: "confirm-trade", expected: token(open, "A", opened), partner: "D", terms },
			"invalid-participant",
		)

		// Ordinary actions are blocked while an offer is open.
		const ordinary = projectFor({ game, viewer: "A" }).turn

		// Abort the test when the fixture does not reach the required state.
		if (ordinary.kind !== "actions") throw new Error("actions")

		for (const attempt of [ordinary.endTurn, ...ordinary.maritime, ...ordinary.builds])
			reject(open, { ...attempt, expected: token(open) }, "negotiation-busy")
		reject(game, { kind: "end-turn", expected: token(game, "B") }, "wrong-seat")
	})

	it("checks affordability on offer, response, counter, and confirm and rejects invalid terms", () => {
		const base = fixture(3)

		const game = Game.make({
			...base,
			seats: Array.map(base.seats, seat =>
				seat.id === "B"
					? { ...seat, hand: zero }
					: seat.id === "A"
						? { ...seat, hand: { ...zero, brick: 2, wool: 1 } }
						: seat,
			),
		})

		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))
		const bTurn = respondingView(open, "B").turn
		expect(bTurn.accept).toEqual(Option.none())
		expect(bTurn.rejection).toEqual(Option.some({ kind: "unaffordable" }))

		// B cannot counter with cards B does not hold.
		reject(
			open,
			{
				kind: "respond-trade",
				expected: Option.getOrThrow(bTurn.counter),
				response: { kind: "countered", terms: altTerms },
			},
			"unaffordable",
		)

		// C can counter asking for lumber that A does not hold; A cannot confirm that counter.
		const cCounter = accepted(
			attemptTurn({
				game: open,
				attempt: {
					kind: "respond-trade",
					expected: Option.getOrThrow(respondingView(open, "C").turn.counter),
					response: { kind: "countered", terms: altTerms },
				},
			}),
		)

		expect(offeringView(cCounter).turn.confirmations).toEqual([])
		reject(
			cCounter,
			{
				kind: "confirm-trade",
				expected: token(cCounter, "A", openOfferOf(cCounter).openedRevision),
				partner: "C",
				terms: altTerms,
			},
			"unaffordable",
		)

		// Safe close still works.
		expect(
			accepted(attemptTurn({ game: cCounter, attempt: offeringView(cCounter).turn.close })).seats,
		).toEqual(game.seats)

		// Unfunded offeror cannot open an offer.
		reject(game, proposal(game, "A", altTerms), "unaffordable")

		// Invalid terms rejected on propose and counter.
		for (const bad of [
			{ give: zero, receive: terms.receive },
			{ give: terms.give, receive: terms.give },
		]) {
			reject(game, { kind: "propose-trade", expected: token(game), terms: bad }, "invalid-trade")
			reject(
				open,
				{
					kind: "respond-trade",
					expected: Option.getOrThrow(respondingView(open, "C").turn.counter),
					response: { kind: "countered", terms: bad },
				},
				"invalid-trade",
			)
		}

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

	it("reserves close, confirm, and end capacity at the revision boundary and rejects corrupt snapshots", () => {
		const base = fixture(3)

		// At MAX - 4, A opens (MAX - 3), B accepts (MAX - 2), then A confirms or closes (MAX - 1) and ends turn (MAX).
		const game = Game.make({ ...base, revision: GameRevision.make(Number.MAX_SAFE_INTEGER - 4) })
		const open = accepted(attemptTurn({ game, attempt: proposal(game) }))

		const agreed = accepted(
			attemptTurn({
				game: open,
				attempt: Option.getOrThrow(respondingView(open, "B").turn.accept),
			}),
		)

		// At MAX - 2, offeror cannot replace, and C cannot respond because the offer would stay open at MAX - 1.
		expect(offeringView(agreed).turn.replace).toEqual(Option.none())
		expect(projectFor({ game: agreed, viewer: "C" }).turn).toEqual({
			kind: "unavailable",
			reason: "revision-exhausted",
		})
		reject(
			agreed,
			{
				kind: "respond-trade",
				expected: token(agreed, "C", openOfferOf(agreed).openedRevision),
				response: { kind: "countered", terms: altTerms },
			},
			"revision-exhausted",
		)

		// Offeror can still confirm B or close, and then end turn reaching MAX.
		for (const attempt of [
			offeringView(agreed).turn.close,
			Option.getOrThrow(Array.head(offeringView(agreed).turn.confirmations)),
		]) {
			const closed = accepted(attemptTurn({ game: agreed, attempt }))
			const turn = actingView(closed).turn

			// An unexpected turn phase invalidates the fixture and must fail the test.
			if (turn.kind !== "actions") throw new Error("actions")
			expect(accepted(attemptTurn({ game: closed, attempt: turn.endTurn })).revision).toBe(
				Number.MAX_SAFE_INTEGER,
			)
		}

		// When B declines at MAX - 3 -> MAX - 2, C's final decline auto-closes to MAX - 1 leaving end-turn at MAX.
		const bDeclined = accepted(
			attemptTurn({ game: open, attempt: respondingView(open, "B").turn.decline }),
		)

		const cTurn = respondingView(bDeclined, "C").turn
		expect(cTurn.counter).toEqual(Option.none())
		expect(cTurn.accept).toEqual(Option.none())
		const autoClosed = accepted(attemptTurn({ game: bDeclined, attempt: cTurn.decline }))
		const nextTurn = actingView(autoClosed).turn

		if (nextTurn.kind !== "actions") throw new Error("actions")
		expect(accepted(attemptTurn({ game: autoClosed, attempt: nextTurn.endTurn })).revision).toBe(
			Number.MAX_SAFE_INTEGER,
		)

		// Corrupt open-offer snapshots are rejected at the Game boundary.
		for (const offer of [
			// Offeror is not active seat.
			{
				from: "B",
				terms,
				openedRevision: base.revision,
				responses: [
					{ seat: "A", response: { kind: "pending" } },
					{ seat: "C", response: { kind: "pending" } },
				],
			},
			// Future openedRevision.
			{
				from: "A",
				terms,
				openedRevision: base.revision + 1,
				responses: [
					{ seat: "B", response: { kind: "pending" } },
					{ seat: "C", response: { kind: "pending" } },
				],
			},
			// Missing seat in responses.
			{
				from: "A",
				terms,
				openedRevision: base.revision,
				responses: [{ seat: "B", response: { kind: "pending" } }],
			},
			// Wrong seat order in responses.
			{
				from: "A",
				terms,
				openedRevision: base.revision,
				responses: [
					{ seat: "C", response: { kind: "pending" } },
					{ seat: "B", response: { kind: "pending" } },
				],
			},
			// All-declined open offer.
			{
				from: "A",
				terms,
				openedRevision: base.revision,
				responses: [
					{ seat: "B", response: { kind: "declined" } },
					{ seat: "C", response: { kind: "declined" } },
				],
			},
			// Invalid offer terms.
			{
				from: "A",
				terms: { give: zero, receive: zero },
				openedRevision: base.revision,
				responses: [
					{ seat: "B", response: { kind: "pending" } },
					{ seat: "C", response: { kind: "pending" } },
				],
			},
			// Invalid counter terms.
			{
				from: "A",
				terms,
				openedRevision: base.revision,
				responses: [
					{ seat: "B", response: { kind: "countered", terms: { give: zero, receive: zero } } },
					{ seat: "C", response: { kind: "pending" } },
				],
			},
		])
			expect(
				Result.isFailure(
					Schema.decodeUnknownResult(Game)({
						...base,
						progress: {
							kind: "running",
							remaining: standardDeck(),
							turn: base.progress.turn,
							activity: { kind: "ready", offer: Option.some(offer) },
						},
					}),
				),
			).toBe(true)
	})
})
