import { createBaseBoard, Resource } from "@settle/game-model"
import { Array, Effect, Option, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { createInitializedFixtureGame, createStartedFixtureGame } from "./deck-fixture"
import {
	actingSeat,
	attemptTurn,
	CardVector,
	failDevelopmentDeck,
	failTheft,
	Game,
	PlayerView,
	projectDraw,
	projectFor,
	resolveDevelopmentDeck,
	resolveRoll,
	resolveTheft,
	SeatId,
	standardDeck,
	TheftIndex,
	type DevelopmentCard,
	type PlayerTurn,
	type TurnAttempt,
	type TurnResult,
	type TurnToken,
} from "./index"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const random = (seed: number) => {
	let state = seed >>> 0

	return (bound: number) => {
		state = (state + 0x6d2b79f5) >>> 0
		let value = Math.imul(state ^ (state >>> 15), state | 1)
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

		return (((value ^ (value >>> 14)) >>> 0) % bound) | 0
	}
}

type Random = ReturnType<typeof random>

const pick = <T>(next: Random, items: readonly T[]): T =>
	// Callers pick only from nonempty collections.
	Option.getOrThrow(Array.get(items, next(items.length)))

const shuffle = <T>(next: Random, items: readonly T[]): T[] => {
	const pool = [...items]
	const result: T[] = []

	while (pool.length > 0) result.push(...pool.splice(next(pool.length), 1))

	return result
}

const zero = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

const encode = Schema.encodeSync(PlayerView)

const view = (game: Game, viewer: SeatId) => projectFor({ game, viewer })

const seated = (game: Game) => Array.map(game.seats, seat => seat.id)

const handOf = (game: Game, seat: SeatId) => view(game, seat).own.hand

const oneCard = (next: Random, hand: CardVector, except: Option.Option<Resource> = Option.none()) =>
	Option.map(
		Option.liftPredicate(
			Array.filter(
				Resource.literals,
				resource => hand[resource] > 0 && !Option.contains(except, resource),
			),
			Array.isReadonlyArrayNonEmpty,
		),
		held => pick(next, held),
	)

const terms = (next: Random, give: CardVector) =>
	Option.map(oneCard(next, give), resource => ({
		give: { ...zero, [resource]: 1 },
		receive: {
			...zero,
			[pick(
				next,
				Array.filter(Resource.literals, other => other !== resource),
			)]: 1,
		},
	}))

const discard = (next: Random, hand: CardVector, required: number) => {
	const left = { ...hand }
	const cards = { ...zero }

	for (let count = 0; count < required; count++) {
		// A discard actor holds at least twice the required count.
		const resource = Option.getOrThrow(oneCard(next, left))
		left[resource]--
		cards[resource]++
	}

	return cards
}

const counterTerms = (next: Random, receiveHand: CardVector) =>
	Option.map(oneCard(next, receiveHand), resource => ({
		give: {
			...zero,
			[pick(
				next,
				Array.filter(Resource.literals, other => other !== resource),
			)]: 1,
		},
		receive: { ...zero, [resource]: 1 },
	}))

const choices = (next: Random, game: Game, seat: SeatId, turn: PlayerTurn): TurnAttempt[][] => {
	const own = handOf(game, seat)

	const proposal = (token: Option.Option<TurnToken>) =>
		token.pipe(
			Option.flatMap(expected =>
				Option.map(
					terms(next, own),
					terms => ({ kind: "propose-trade", expected, terms }) satisfies TurnAttempt,
				),
			),
			Option.toArray,
		)

	switch (turn.kind) {
		case "awaiting-roll":
			return [[turn.roll], [turn.roll], [...turn.plays]]
		case "actions":
			return [
				[...turn.builds],
				[...turn.maritime],
				[turn.endTurn],
				[turn.endTurn],
				[...Option.toArray(turn.buy)],
				[...turn.plays],
				proposal(turn.proposal),
			]
		case "responding":
			return [
				[...Option.toArray(turn.accept)],
				[turn.decline],
				turn.counter.pipe(
					Option.flatMap(expected =>
						Option.map(
							counterTerms(next, own),
							terms =>
								({
									kind: "respond-trade",
									expected,
									response: { kind: "countered", terms },
								}) satisfies TurnAttempt,
						),
					),
					Option.toArray,
				),
			]
		case "offering":
			return [[...turn.confirmations], [turn.close], proposal(turn.replace)]
		case "discarding":
			return [
				[{ kind: "discard", expected: turn.expected, cards: discard(next, own, turn.required) }],
			]
		case "moving-robber":
			return [[...turn.moves]]
		case "choosing-victim":
			return [[...turn.choices]]
		case "free-roads":
			return [[...turn.roads]]
		default:
			return []
	}
}

const step = (next: Random, game: Game): Option.Option<Game> => {
	const draw = projectDraw({ game })

	if (Option.isSome(draw)) {
		const pending = draw.value

		const result: Option.Option<TurnResult> =
			pending.kind === "deck-pending"
				? Option.some(
						resolveDevelopmentDeck({
							game,
							request: pending.request,
							deck: shuffle(next, standardDeck()),
						}),
					)
				: pending.kind === "roll-pending"
					? Option.some(
							resolveRoll({
								game,
								request: pending.request,
								dice: [
									pick(next, [1, 2, 3, 4, 5, 6] as const),
									pick(next, [1, 2, 3, 4, 5, 6] as const),
								],
							}),
						)
					: pending.kind === "theft-pending"
						? Option.some(
								resolveTheft({
									game,
									request: pending.request,
									cardIndex: TheftIndex.make(next(pending.request.cardCount)),
								}),
							)
						: Option.none()

		return Option.flatMap(result, result =>
			result.kind === "accepted" ? Option.some(result.game) : Option.none(),
		)
	}

	const groups = Array.filter(
		Array.flatMap(seated(game), seat => choices(next, game, seat, view(game, seat).turn)),
		Array.isReadonlyArrayNonEmpty,
	)

	if (groups.length === 0) return Option.none()
	const result = attemptTurn({ game, attempt: pick(next, pick(next, groups)) })

	return result.kind === "accepted" ? Option.some(result.game) : Option.some(game)
}

const walk = (seatCount: 3 | 4, seed: number, steps: number): Game[] => {
	const next = random(seed)
	let game = createInitializedFixtureGame({ board, seatCount, generation: seed })
	const states = [game]

	for (let count = 0; count < steps; count++) {
		const advanced = step(next, game)

		if (Option.isNone(advanced)) break
		game = advanced.value
		states.push(game)
	}

	return states
}

const states = Array.flatMap(
	[
		[3, 11],
		[3, 12],
		[4, 13],
		[4, 14],
	] as const,
	([count, seed]) => walk(count, seed, 400),
)

const exchangeHands = (next: Random, game: Game, viewer: SeatId): Game["seats"] => {
	const seats = Array.map(game.seats, seat => ({ ...seat, hand: { ...seat.hand } }))
	const others = Array.filter(seats, seat => seat.id !== viewer)

	for (let round = 0; round < 6; round++) {
		const from = pick(next, others)
		const to = pick(next, others)
		const out = oneCard(next, from.hand)

		if (from === to || Option.isNone(out)) continue
		const back = oneCard(next, to.hand, out)

		if (Option.isNone(back)) continue
		from.hand[out.value]--
		to.hand[out.value]++
		to.hand[back.value]--
		from.hand[back.value]++
	}

	return seats
}

const shuffleHiddenDevelopment = (
	next: Random,
	game: Game,
	viewer: SeatId,
	seats: Game["seats"],
): Game => {
	if (game.progress.kind !== "running" && game.progress.kind !== "finished")
		return Game.make({ ...game, seats })
	const progress = game.progress

	const winner = progress.kind === "finished" ? Option.some(progress.winner) : Option.none<SeatId>()

	const hidden = (seat: SeatId) => seat !== viewer && !Option.contains(winner, seat)

	const pool = shuffle(next, [
		...progress.remaining,
		...Array.flatMap(seats, seat =>
			hidden(seat.id) ? [...seat.development.ready, ...seat.development.new] : [],
		),
	])

	const take = (count: number): DevelopmentCard[] => pool.splice(0, count)

	const dealt = Array.map(seats, seat =>
		hidden(seat.id)
			? {
					...seat,
					development: {
						...seat.development,
						ready: take(seat.development.ready.length),
						new: take(seat.development.new.length),
					},
				}
			: seat,
	)

	return Game.make({ ...game, seats: dealt, progress: { ...progress, remaining: pool } })
}

const variantFor = (next: Random, game: Game, viewer: SeatId): Option.Option<Game> => {
	for (let attempt = 0; attempt < 8; attempt++) {
		const seats = exchangeHands(next, game, viewer)

		if (
			game.progress.kind === "running" &&
			game.progress.activity.kind === "ready" &&
			Option.isSome(game.progress.activity.offer)
		) {
			const offer = game.progress.activity.offer.value
			const proposer = Option.getOrThrow(Array.findFirst(seats, seat => seat.id === offer.from))

			if (Array.some(Resource.literals, r => proposer.hand[r] < offer.terms.give[r])) continue

			// Accepted and countered responses publicly revealed that those seats hold their promised cards.
			const violatesResponse = Array.some(offer.responses, entry => {
				if (entry.response.kind !== "accepted" && entry.response.kind !== "countered") return false

				const needed =
					entry.response.kind === "accepted" ? offer.terms.receive : entry.response.terms.receive

				const seat = Option.getOrThrow(Array.findFirst(seats, item => item.id === entry.seat))

				return Array.some(Resource.literals, r => seat.hand[r] < needed[r])
			})

			if (violatesResponse) continue
		}

		return Option.some(shuffleHiddenDevelopment(next, game, viewer, seats))
	}

	return Option.none()
}

const gameEqual = Schema.toEquivalence(Game)

const handEqual = Schema.toEquivalence(CardVector)

const viewEqual = Schema.toEquivalence(PlayerView)

const hiddenDiffers = (game: Game, variant: Game) => !gameEqual(game, variant)

const attemptsIn = (turn: PlayerTurn): readonly TurnToken[] => {
	switch (turn.kind) {
		case "none":
		case "unavailable":
			return []
		case "free-roads":
			return Array.map(turn.roads, attempt => attempt.expected)
		case "awaiting-roll":
			return [turn.roll.expected, ...Array.map(turn.plays, attempt => attempt.expected)]
		case "actions":
			return [
				...Option.toArray(turn.proposal),
				...Array.map(turn.builds, attempt => attempt.expected),
				...Array.map(turn.maritime, attempt => attempt.expected),
				turn.endTurn.expected,
				...turn.buy.pipe(
					Option.map(attempt => attempt.expected),
					Option.toArray,
				),
				...Array.map(turn.plays, attempt => attempt.expected),
			]
		case "responding":
			return [
				...turn.accept.pipe(
					Option.map(attempt => attempt.expected),
					Option.toArray,
				),
				turn.decline.expected,
				...Option.toArray(turn.counter),
			]
		case "offering":
			return [
				...Array.map(turn.confirmations, attempt => attempt.expected),
				...Option.toArray(turn.replace),
				turn.close.expected,
			]
		case "discarding":
			return [turn.expected]
		case "moving-robber":
			return Array.map(turn.moves, attempt => attempt.expected)
		case "choosing-victim":
			return Array.map(turn.choices, attempt => attempt.expected)
	}
}

const phaseOf = (game: Game) => {
	const draw = projectDraw({ game })

	if (Option.isSome(draw)) return draw.value.kind
	const phase = view(game, actingSeat({ game })).phase

	return phase.kind === "actions" && Option.isSome(phase.offer) ? "offer" : phase.kind
}

const first = <T>(items: readonly T[]): T => Option.getOrThrow(Array.head(items))

const findState = (predicate: (game: Game) => boolean) => first(Array.filter(states, predicate))

const accepted = (result: TurnResult): Game => {
	// A rejected fixture transition must fail the test.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

/** Gives the active seat a ready Road Building card in an actions state and plays it. */
const freeRoads = (): Game => {
	for (const game of states) {
		if (game.progress.kind !== "running" || phaseOf(game) !== "actions") continue
		const progress = game.progress
		const active = progress.turn.seat
		const index = progress.remaining.indexOf("road-building")

		if (index < 0 || progress.turn.actionCardUsed) continue
		const remaining = [...progress.remaining]
		remaining.splice(index, 1)

		const stocked = {
			...game,
			seats: Array.map(game.seats, seat =>
				seat.id === active
					? {
							...seat,
							development: {
								...seat.development,
								ready: [...seat.development.ready, "road-building" as const],
							},
						}
					: seat,
			),
			progress: { ...progress, remaining },
		}

		if (!Schema.is(Game)(stocked)) continue
		const turn = view(stocked, active).turn

		if (turn.kind !== "actions") continue
		const play = Array.findFirst(turn.plays, attempt => attempt.kind === "play-road-building")

		if (Option.isNone(play)) continue
		const result = attemptTurn({ game: stocked, attempt: play.value })

		if (result.kind === "accepted" && phaseOf(result.game) === "free-roads") return result.game
	}

	throw new Error("No state can enter free roads")
}

describe("player view", () => {
	it("generated games reach every phase a viewer can observe", () => {
		const phases = new Set(Array.map(states, phaseOf))

		for (const phase of [
			"awaiting-roll",
			"roll-pending",
			"actions",
			"offer",
			"discarding",
			"moving-robber",
			"choosing-victim",
			"theft-pending",
		])
			expect(phases).toContain(phase)
	})

	it("reveals nothing beyond what public play reveals, holding public bank totals fixed", () => {
		const next = random(99)
		let compared = 0
		let changed = 0

		for (const game of states)
			for (const viewer of seated(game)) {
				const variant = variantFor(next, game, viewer)

				if (Option.isNone(variant)) continue
				compared++

				if (hiddenDiffers(game, variant.value)) changed++
				expect(view(variant.value, viewer).bank).toEqual(view(game, viewer).bank)
				expect(encode(view(variant.value, viewer))).toEqual(encode(view(game, viewer)))
			}

		expect(compared).toBeGreaterThan(states.length * 3 * 0.95)
		expect(changed).toBeGreaterThan(compared * 0.8)
	}, 10_000)

	it("reveals nothing beyond what public play reveals during free roads and pending or failed draws", () => {
		const started = createStartedFixtureGame({ board, seatCount: 4, generation: 21 })

		// A started game is always deck-pending.
		if (started.progress.kind !== "deck-pending") throw new Error("Expected pending deck")

		const deckFailed = accepted(
			failDevelopmentDeck({ game: started, request: started.progress.request }),
		)

		const theftPending = findState(game =>
			Option.exists(projectDraw({ game }), draw => draw.kind === "theft-pending"),
		)

		const theft = Option.getOrThrow(projectDraw({ game: theftPending }))

		// The search above guarantees a pending theft.
		if (theft.kind !== "theft-pending") throw new Error("Expected pending theft")
		const theftFailed = accepted(failTheft({ game: theftPending, request: theft.request }))

		const extra = [
			{ name: "deck-pending", game: started },
			{ name: "deck-failed", game: deckFailed },
			{ name: "roll-pending", game: findState(game => phaseOf(game) === "roll-pending") },
			{ name: "theft-pending", game: theftPending },
			{ name: "theft-failed", game: theftFailed },
			{ name: "free-roads", game: freeRoads() },
		]

		const next = random(31)

		for (const { name, game } of extra) {
			let compared = 0

			for (const viewer of seated(game)) {
				const variant = variantFor(next, game, viewer)

				if (Option.isNone(variant)) continue
				compared++
				expect(view(variant.value, viewer).bank, name).toEqual(view(game, viewer).bank)
				expect(encode(view(variant.value, viewer)), name).toEqual(encode(view(game, viewer)))
			}

			expect(compared, name).toBeGreaterThan(0)
		}

		expect(phaseOf(extra[5]?.game ?? started)).toBe("free-roads")
	})

	it("detects a view that would reveal more than public play reveals", () => {
		const game = findState(
			candidate =>
				phaseOf(candidate) === "actions" &&
				Array.every(candidate.seats, seat =>
					Array.some(Resource.literals, resource => seat.hand[resource] > 0),
				),
		)

		const viewer = actingSeat({ game })
		const variant = Option.getOrThrow(variantFor(random(5), game, viewer))

		// A changed opponent sees its own new hand, so the comparison can observe a difference.
		const changed = Option.getOrThrow(
			Array.findFirst(
				variant.seats,
				(seat, index) =>
					!Option.exists(Array.get(game.seats, index), original =>
						handEqual(original.hand, seat.hand),
					),
			),
		).id

		expect(changed).not.toBe(viewer)
		expect(encode(view(variant, changed))).not.toEqual(encode(view(game, changed)))
	})

	it("shows a third seat the same view whichever card a theft takes", () => {
		const pending = findState(game => {
			const draw = projectDraw({ game })

			if (Option.isNone(draw) || draw.value.kind !== "theft-pending") return false
			const victim = draw.value.request.victim
			const hand = Option.getOrThrow(Array.findFirst(game.seats, seat => seat.id === victim)).hand

			return Array.filter(Resource.literals, resource => hand[resource] > 0).length > 1
		})

		const draw = Option.getOrThrow(projectDraw({ game: pending }))

		// The fixture search guarantees a pending theft.
		if (draw.kind !== "theft-pending") throw new Error("Expected pending theft")
		const { request } = draw

		const outcomes = Array.map(Array.range(0, request.cardCount - 1), index => {
			const result = resolveTheft({ game: pending, request, cardIndex: TheftIndex.make(index) })

			// Every index below the card count resolves.
			if (result.kind !== "accepted") throw new Error("Expected theft")

			return result.game
		})

		const thief = request.expected.seat
		const third = Array.filter(seated(pending), seat => seat !== thief && seat !== request.victim)

		const stolen = Array.dedupeWith(
			Array.map(outcomes, game => handOf(game, thief)),
			handEqual,
		)

		expect(stolen.length).toBeGreaterThan(1)

		for (const seat of third) {
			const views = Array.dedupeWith(
				Array.map(outcomes, game => view(game, seat)),
				viewEqual,
			)

			expect(views).toHaveLength(1)
		}

		for (const game of outcomes) {
			const before = view(pending, thief).seats
			const after = view(game, thief).seats

			const count = (seats: typeof before, seat: SeatId) =>
				Option.getOrThrow(Array.findFirst(seats, item => item.id === seat)).handCount

			expect(count(after, thief)).toBe(count(before, thief) + 1)
			expect(count(after, request.victim)).toBe(count(before, request.victim) - 1)
		}
	})
})

describe("player view capabilities", () => {
	it("gives every attempt only to the viewer it names", () => {
		for (const game of states)
			for (const viewer of seated(game))
				for (const token of attemptsIn(view(game, viewer).turn)) expect(token.seat).toBe(viewer)
	})

	it("gives non-acting viewers no attempt while draws are pending or the turn belongs to one seat", () => {
		for (const game of states) {
			const phase = phaseOf(game)
			const active = game.progress.turn.seat

			for (const viewer of seated(game)) {
				const turn = view(game, viewer).turn

				if (Option.isSome(projectDraw({ game }))) expect(turn).toEqual({ kind: "none" })
				else if (
					viewer !== active &&
					(phase === "awaiting-roll" ||
						phase === "moving-robber" ||
						phase === "choosing-victim" ||
						phase === "free-roads" ||
						phase === "terminal")
				)
					expect(turn).toEqual({ kind: "none" })
			}
		}
	})

	it("gives every owing seat its own discard at the window revision and every other seat nothing", () => {
		const game = findState(candidate => phaseOf(candidate) === "discarding")

		// The fixture search guarantees a discard window.
		if (game.progress.kind !== "running" || game.progress.activity.kind !== "discarding")
			throw new Error("Expected discarding")
		const { opened, owing } = game.progress.activity.window

		for (const viewer of seated(game)) {
			const turn = view(game, viewer).turn
			expect(view(game, viewer).phase).toMatchObject({ kind: "discarding", owing })

			if (owing.includes(viewer)) {
				expect(turn.kind).toBe("discarding")
				expect(attemptsIn(turn)).toEqual([
					{ generation: game.generation, revision: opened, seat: viewer },
				])
			} else expect(turn).toEqual({ kind: "none" })
		}
	})

	it("gives the offeror confirmations, replace, and close, and every other seat its open-table response", () => {
		const game = findState(candidate => phaseOf(candidate) === "offer")
		const phase = view(game, actingSeat({ game })).phase

		// The fixture search guarantees an open offer.
		if (phase.kind !== "actions" || Option.isNone(phase.offer)) throw new Error("Expected offer")
		const offer = phase.offer.value

		const offerToken = (seat: SeatId) => ({
			generation: game.generation,
			revision: offer.openedRevision,
			seat,
		})

		for (const viewer of seated(game)) {
			const turn = view(game, viewer).turn
			expect(view(game, viewer).phase).toEqual(phase)

			if (viewer === offer.from) {
				expect(turn.kind).toBe("offering")

				// The offeror's turn is narrowed by the assertion above.
				if (turn.kind !== "offering") throw new Error("Expected offering")
				expect(turn.close).toEqual({ kind: "close-trade", expected: offerToken(viewer) })
				expect(attemptTurn({ game, attempt: turn.close }).kind).toBe("accepted")
			} else {
				expect(turn.kind).toBe("responding")

				// Each non-offeror's turn is narrowed by the assertion above.
				if (turn.kind !== "responding") throw new Error("Expected response")
				expect(turn.decline).toEqual({
					kind: "respond-trade",
					expected: offerToken(viewer),
					response: { kind: "declined" },
				})
				expect(Option.isSome(turn.accept) || Option.isSome(turn.rejection)).toBe(true)
				expect(attemptTurn({ game, attempt: turn.decline }).kind).toBe("accepted")
			}
		}
	})
})

describe("player view hidden points", () => {
	const publicPoints = (game: Game, seat: SeatId) =>
		Option.getOrThrow(Array.findFirst(view(game, seat).seats, item => item.id === seat)).points

	const strengthen = (game: Game, hidden: DevelopmentCard): Option.Option<Game> => {
		if (game.progress.kind !== "running") return Option.none()
		const active = game.progress.turn.seat
		const pool = [...game.progress.remaining]

		const take = (kind: DevelopmentCard) => {
			const index = pool.indexOf(kind)

			return index < 0 ? [] : pool.splice(index, 1)
		}

		const knights = Array.filter(
			[...take("knight"), ...take("knight"), ...take("knight")],
			card => card === "knight",
		)

		const buildings = Array.map(game.buildings, building =>
			building.seat === active ? { ...building, kind: "city" as const } : building,
		)

		const armed = {
			...game,
			buildings,
			awards: { ...game.awards, largestArmy: Option.some(active) },
			seats: Array.map(game.seats, seat =>
				seat.id === active
					? {
							...seat,
							development: {
								...seat.development,
								played: [...seat.development.played, ...knights],
							},
						}
					: seat,
			),
			progress: { ...game.progress, remaining: pool },
		}

		if (!Schema.is(Game)(armed)) return Option.none()
		const missing = 10 - publicPoints(armed, active)
		const cards = Array.flatMap(Array.range(1, missing), () => take(hidden))

		if (missing < 1 || cards.length !== missing) return Option.none()

		const stocked = {
			...armed,
			seats: Array.map(armed.seats, seat =>
				seat.id === active
					? {
							...seat,
							development: { ...seat.development, ready: [...seat.development.ready, ...cards] },
						}
					: seat,
			),
			progress: { ...armed.progress, remaining: pool },
		}

		return Schema.is(Game)(stocked) ? Option.some(stocked) : Option.none()
	}

	const running = findState(
		candidate =>
			phaseOf(candidate) === "actions" &&
			Option.isSome(strengthen(candidate, "victory-point")) &&
			Option.isSome(strengthen(candidate, "knight")),
	)

	const points = Option.getOrThrow(strengthen(running, "victory-point"))
	const knights = Option.getOrThrow(strengthen(running, "knight"))
	const active = running.progress.turn.seat
	const hidden = 10 - publicPoints(points, active)

	const finish = (game: Game) => {
		// The fixture is built from a running game.
		if (game.progress.kind !== "running") throw new Error("Expected running game")

		return Game.make({
			...game,
			progress: {
				kind: "finished",
				winner: game.progress.turn.seat,
				turn: game.progress.turn,
				remaining: game.progress.remaining,
			},
		})
	}

	it("hides hidden victory points from every other viewer until the game finishes", () => {
		for (const viewer of seated(points)) {
			expect(view(points, viewer).winner).toEqual(Option.none())

			if (viewer !== active)
				expect(encode(view(points, viewer))).toEqual(encode(view(knights, viewer)))
		}
	})

	it("reveals nothing beyond what public play reveals once the game finishes", () => {
		const next = random(47)
		const finished = finish(points)
		let compared = 0

		for (const viewer of seated(finished)) {
			const variant = variantFor(next, finished, viewer)

			if (Option.isNone(variant)) continue
			compared++
			expect(encode(view(variant.value, viewer))).toEqual(encode(view(finished, viewer)))
		}

		expect(compared).toBe(seated(finished).length)
	})

	it("shows every viewer the winner's hidden-point total once the game finishes", () => {
		const finished = finish(points)

		for (const viewer of seated(finished)) {
			const projected = view(finished, viewer)
			expect(projected.phase).toEqual({ kind: "terminal", winner: active })
			expect(projected.winner).toEqual(Option.some({ seat: active, total: 10, hidden }))
			expect(projected.turn).toEqual({ kind: "none" })
		}
	})
})
