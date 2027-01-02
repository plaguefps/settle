import type { BotView, PlayingBotView } from "./view"
import {
	attemptPlacement,
	BuildingCosts,
	type DevelopmentCard,
	projectSetup,
	roadLength,
	type TurnAttempt,
} from "@settle/game-engine"
import { type HexId, Resource } from "@settle/game-model"
import { Array, Effect, Option, Random, Record } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { armyShare } from "./awards"
import { nearBest, resourceOf } from "./board"
import { decide } from "./decide"
import { contextOf, exposure, goalOf } from "./goal"
import { type Hand, none } from "./hand"
import { type Income, roundsTo, speed } from "./income"
import { stealValue } from "./robber"
import {
	act,
	at,
	board,
	elsewhere,
	freshSetup,
	laidOut,
	laidOutGame,
	placing,
	playTurn,
	stop,
	withTurn,
} from "./view-fixture"
import { Weights } from "./weights"

const cards = (some: Partial<Hand>): Hand => ({ ...none, ...some })

/** The distinct attempts 40 seeds of `decide` give for one view. */
const choices = (view: BotView) =>
	Array.dedupe(
		Array.getSomes(
			Array.map(Array.range(1, 40), seed =>
				Effect.runSync(decide(view).pipe(Random.withSeed(seed))),
			),
		),
	)

const build = (attempt: TurnAttempt) =>
	attempt.kind === "build" ? attempt.target.kind : attempt.kind

describe("income", () => {
	const income = (some: Partial<Hand>, rates: Partial<Hand> = {}): Income => ({
		cards: cards(some),
		rates: { lumber: 4, wool: 4, grain: 4, brick: 4, ore: 4, ...rates },
	})

	const city = BuildingCosts.city

	it("counts the rounds until the average income pays for something", () => {
		const rounds = (hand: Partial<Hand>, some: Partial<Hand>) =>
			roundsTo(income(some))(city)(cards(hand))

		expect(rounds({ ore: 3, grain: 2 }, { ore: 1 })).toBe(0)
		expect(rounds({ ore: 1, grain: 2 }, { ore: 1 })).toBeCloseTo(2)
		expect(rounds({ ore: 3, grain: 1 }, { grain: 0.5 })).toBeCloseTo(2)
	})

	it("counts spare cards and ports as a way to pay, and no way at all as far off", () => {
		const short = cards({ ore: 3, grain: 1 })

		const rounds = (wool: number, rates: Partial<Hand> = {}) =>
			roundsTo(income({ wool }, rates))(city)(short)

		expect(rounds(1)).toBeCloseTo(4)
		expect(rounds(1, { wool: 2 })).toBeCloseTo(2)
		expect(rounds(0)).toBe(Weights.maxRounds)
		// The bank makes up the difference now, which is nearly as good as holding the card.
		expect(roundsTo(income({}))(city)(cards({ ore: 3, grain: 1, wool: 4 }))).toBeLessThan(
			Weights.minRounds,
		)
	})

	it("rates cards that go together above as many of one kind", () => {
		const mixed = income({ lumber: 0.3, brick: 0.3, wool: 0.3, grain: 0.3, ore: 0.3 })

		expect(speed(mixed)).toBeGreaterThan(speed(income({ wool: 1.5 })))
	})
})

describe("winning this turn", () => {
	const hidden = Array.replicate("victory-point" as const, 4)

	/** Seat A with nine points: two cities, a settlement and four hidden victory cards. */
	const nine = (hand: Partial<Hand>, more: Parameters<typeof laidOut>[0] = {}) =>
		laidOut({
			hand: cards(hand),
			development: [...hidden, "knight"],
			own: [at(stop(0), "A", "city"), at(stop(2), "A", "city"), at(stop(4), "A")],
			roads: 4,
			...more,
		})

	it("builds the point it needs before anything else, whatever the dice of its own choices say", () => {
		const view = nine({ ore: 4, wool: 3, grain: 4 })

		expect(Array.map(choices(view), attempt => "kind" in attempt && build(attempt))).toEqual([
			"city",
		])
	})

	it("trades with the bank for the card that wins", () => {
		const view = nine({ ore: 3, grain: 1, wool: 4 })

		expect(act(view)).toMatchObject({
			kind: "maritime",
			terms: { give: { wool: 3 }, receive: { grain: 1 } },
		})
	})

	it("plays the Knight that brings Largest Army and the win, even before the roll", () => {
		const view = nine({}, { knights: 2 })

		expect(act(view)).toMatchObject({ kind: "play-knight" })

		// The engine projects the same play before the roll.
		if (view.view.turn.kind !== "actions") throw new Error("Expected actions")
		const { plays, endTurn } = view.view.turn
		const roll = { kind: "roll", expected: endTurn.expected } as const

		expect(act(withTurn(view, { kind: "awaiting-roll", roll, plays }))).toMatchObject({
			kind: "play-knight",
		})
		expect(act(withTurn(nine({}), { kind: "awaiting-roll", roll, plays }))).toEqual(roll)
	})

	it("finishes every run that wins, however it is paid for", () => {
		/** Seat A with eight points: two cities and four hidden victory cards. */
		const eight = { own: [at(stop(0), "A", "city"), at(stop(2), "A", "city")] }
		const hand = (some: Partial<Hand>) => ({ hand: cards(some) })

		const holds = (...some: ReadonlyArray<DevelopmentCard>) => ({
			development: [...hidden, ...some],
		})

		const four = {
			roads: 4,
			own: [at(stop(0), "A", "city"), at(stop(2), "A", "city"), at(stop(4), "A")],
		}

		const layouts = {
			"a city after a Year of Plenty": {
				...four,
				...hand({ ore: 2, grain: 1 }),
				...holds("year-of-plenty", "knight"),
			},
			"a city with the bank's help, twice": {
				...four,
				...hand({ ore: 2, grain: 1, wool: 8 }),
				...holds(),
			},
			"Longest Road, three roads away": {
				...eight,
				roads: 2,
				...hand({ lumber: 3, brick: 3 }),
				...holds(),
			},
			"Longest Road with two free roads": { ...eight, roads: 3, ...holds("road-building") },
			"Longest Road with two free roads and one paid": {
				...eight,
				roads: 2,
				...hand({ lumber: 1, brick: 1 }),
				...holds("road-building"),
			},
		}

		for (const [name, layout] of Record.toEntries(layouts)) {
			const { moves, game } = playTurn(laidOutGame(layout))

			expect({ name, moves, ends: game.progress.kind }).toMatchObject({ name, ends: "finished" })
		}
	})

	it("starts no run that the bank cannot finish", () => {
		const view = nine({ ore: 3, grain: 1, wool: 4 })
		const bank = Option.map(view.view.bank, cards => ({ ...cards, grain: 0 }))

		expect(act({ ...view, view: { ...view.view, bank } })).not.toMatchObject({
			terms: { receive: { grain: 1 } },
		})
	})
})

describe("awards", () => {
	/** Seat A, out of settlements to place, with a road of `length`, and B holding the award with `held`. */
	const racing = (length: number, held: number, hand: Partial<Hand>): PlayingBotView => {
		const view = laidOut({
			hand: cards(hand),
			roads: length,
			awards: { longestRoad: Option.some("B"), largestArmy: Option.none() },
		})

		return {
			...view,
			view: {
				...view.view,
				seats: Array.map(view.view.seats, seat =>
					seat.id === "A"
						? { ...seat, supply: { ...seat.supply, settlements: 0 } }
						: seat.id === "B"
							? { ...seat, roadLength: held, longestRoad: true }
							: seat,
				),
			},
		}
	}

	it("builds the road that takes Longest Road from a rival", () => {
		const view = racing(5, 5, { lumber: 1, brick: 1 })
		const attempt = act(view)

		if (attempt.kind !== "build" || attempt.target.kind !== "road")
			throw new Error(`Expected a road, not ${attempt.kind}`)

		const roads = [...view.view.roads, { edge: attempt.target.edge, seat: "A" as const }]
		const pieces = { board, roads, buildings: view.view.buildings }

		expect(roadLength({ pieces, seat: "A" })).toBe(6)
	})

	it("leaves the award alone when the rival is out of reach", () => {
		expect(act(racing(3, 9, { lumber: 1, brick: 1 })).kind).toBe("end-turn")
	})

	it("values a development card more the nearer Largest Army is, and no more once its Knights are in hand", () => {
		const share = (played: number, knights: number) =>
			armyShare(
				laidOut({
					knights: played,
					development: Array.take(["knight", "knight", "knight"], knights),
				}).view,
			)

		expect(share(2, 0)).toBeGreaterThan(share(1, 0))
		expect(share(1, 1)).toBe(share(2, 0))
		expect(share(1, 2)).toBe(0)
	})
})

describe("sevens", () => {
	it("discards what its goal does not need", () => {
		const view = laidOut({ hand: cards({ ore: 3, grain: 2, lumber: 3, wool: 1 }) })

		// The fixture's turn carries the token every attempt needs.
		if (view.view.turn.kind !== "actions") throw new Error("Expected actions")
		const { expected } = view.view.turn.endTurn
		const discard = act(withTurn(view, { kind: "discarding", expected, required: 4 }))

		expect(discard).toEqual({
			kind: "discard",
			expected,
			cards: cards({ lumber: 3, wool: 1 }),
		})
	})

	it("trades down with the bank before it ends a turn above seven cards, and not below", () => {
		expect(act(laidOut({ hand: cards({ lumber: 9 }) })).kind).toBe("maritime")
		expect(act(laidOut({ hand: cards({ lumber: 5 }) })).kind).toBe("end-turn")
	})

	it("counts only a hand above seven as at risk", () => {
		const risk = exposure(contextOf(laidOut({})))

		expect(risk(cards({ wool: 7 }))).toBe(0)
		expect(risk(cards({ wool: 12 }))).toBeGreaterThan(risk(cards({ wool: 8 })))
	})

	it("counts the limit the table chose", () => {
		const view = laidOut({})
		const rules = { ...view.view.rules, cardLimit: 12 }
		const risk = exposure(contextOf({ ...view, view: { ...view.view, rules } }))

		expect(risk(cards({ wool: 12 }))).toBe(0)
		expect(risk(cards({ wool: 13 }))).toBeGreaterThan(0)
	})
})

describe("robber", () => {
	const producing = (resource: Resource) =>
		Option.getOrThrow(
			Array.findFirst(
				Array.filter(board.hexes, ({ face }) => Option.contains(resourceOf(face), resource)),
				({ vertices }) => Array.some(vertices, vertex => elsewhere.includes(vertex)),
			),
		)

	const stealing = (view: PlayingBotView) => stealValue(contextOf(view))

	it("steals from the seat closest to winning, whoever holds more cards", () => {
		const view = laidOut({})

		const seats = Array.map(view.view.seats, seat =>
			seat.id === "B" ? { ...seat, points: 8, handCount: 1 } : { ...seat, handCount: 6 },
		)

		const steal = stealing({ ...view, view: { ...view.view, seats } })

		expect(steal("B")).toBeGreaterThan(steal("C"))
	})

	it("steals nothing from an empty hand, and prefers a seat that earns what its goal lacks", () => {
		const on = (resource: Resource) =>
			Option.getOrThrow(
				Array.findFirst(producing(resource).vertices, vertex => elsewhere.includes(vertex)),
			)

		const view = laidOut({
			hand: cards({ ore: 3 }),
			rivals: [
				at(on("grain"), "B"),
				at(on("wool"), "C"),
				...Array.map(
					Array.take(
						Array.filter(elsewhere, vertex => ![on("grain"), on("wool")].includes(vertex)),
						2,
					),
					vertex => at(vertex, "C"),
				),
			],
		})

		expect(Option.map(goalOf(contextOf(view))(cards({ ore: 3 })), ({ cost }) => cost)).toEqual(
			Option.some(BuildingCosts.city),
		)
		expect(stealing(view)("B")).toBeGreaterThan(stealing(view)("C"))

		const broke = Array.map(view.view.seats, seat => ({ ...seat, handCount: 0 }))

		expect(stealing({ ...view, view: { ...view.view, seats: broke } })("B")).toBe(0)
	})
})

describe("variety", () => {
	it("keeps only choices within the near-equal band of the best", () => {
		const near = nearBest({ within: 0.1, score: (score: number) => score })

		expect(near([1, 0.91, 0.89, 0])).toEqual([1, 0.91])
		expect(near([-1000, -2000])).toEqual([-1000])
		expect(near([])).toEqual([])
	})

	it("opens one board in different ways from one game to the next", () => {
		/** Where every seat settles when the bot places for all of them. */
		const opening = Effect.gen(function* () {
			let setup = freshSetup()
			const settled: Array<string> = []

			for (;;) {
				const { progress } = projectSetup(setup)

				if (progress.kind === "complete") return settled
				const choice = yield* decide(placing({ setup, viewer: progress.seat }))
				const attempt = Option.getOrThrow(choice)

				// A placing view only ever yields a placement.
				if (!("placement" in attempt)) throw new Error("Expected a placement")
				const placed = attemptPlacement({ setup, attempt })

				// The bot's placements are always legal.
				if (placed.kind === "rejected") throw new Error(placed.reason.kind)
				setup = placed.setup

				if (attempt.placement.kind === "settlement") settled.push(attempt.placement.vertex)
			}
		})

		const openings = Array.map(Array.range(1, 5), seed =>
			Effect.runSync(opening.pipe(Random.withSeed(seed))),
		)

		expect(Array.dedupe(Array.map(openings, Array.join(" "))).length).toBeGreaterThan(1)
	})

	it("moves the robber to different hexes when they hurt about as much, never to its own", () => {
		const own = [stop(0), stop(2)]
		const view = laidOut({})

		// The fixture's turn carries the token every attempt needs.
		if (view.view.turn.kind !== "actions") throw new Error("Expected actions")
		const { expected } = view.view.turn.endTurn

		const ownHexes: ReadonlyArray<HexId> = Array.map(
			Array.filter(board.hexes, hex => Array.some(own, vertex => hex.vertices.includes(vertex))),
			hex => hex.id,
		)

		const moves = Array.map(board.hexes, ({ id }) => ({
			kind: "move-robber" as const,
			expected,
			target: { kind: "hex" as const, hex: id },
		}))

		for (const attempt of choices(withTurn(view, { kind: "moving-robber", moves })))
			if ("kind" in attempt && attempt.kind === "move-robber")
				expect(ownHexes).not.toContain(attempt.target.hex)
	})
})
