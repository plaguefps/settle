import type { CardVector, Dice, PlayerView, SeatId, TurnAttempt } from "@settle/game-engine"
import type { LastAction, RoomSnapshot, RoomStage } from "@settle/protocol"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	Game,
	projectDraw,
	projectFor,
	projectPlacement,
	projectSetup,
	resolveRoll,
	resolveTheft,
	type Setup,
	terrainResource,
	TheftIndex,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../../../test/fixtures/development-fixture"
import { purchaseGame } from "../../../test/fixtures/game-fixture"
import { frameOf, offerGame, rollGame, victimGame } from "../../../test/fixtures/room-fixture"
import { cardsOf, noCards } from "../../lib/cards"
import { arrivingAt, type Flight, flightsOf, landedBank, landedHand } from "./flights"

const stageFor = (game: Game, viewer: SeatId) => frameOf({ game, viewer, version: 5 }).stage

const viewOf = (game: Game, viewer: SeatId) => projectFor({ game, viewer })

const rolled = (game: Game, dice: Dice) => {
	const { turn } = viewOf(game, "A")

	// The fixtures leave seat A to roll.
	if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
	const asked = attemptTurn({ game, attempt: turn.roll })

	if (asked.kind !== "accepted") throw new Error(asked.reason.kind)
	const draw = Option.getOrThrow(projectDraw({ game: asked.game }))

	if (draw.kind !== "roll-pending") throw new Error("Expected a pending roll")
	const result = resolveRoll({ game: asked.game, request: draw.request, dice })

	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

/** What the bank paid for a roll, which the roll says as every seat sees it. */
const rollPaid = (before: Game, after: Game) => {
	const held = (game: Game, resource: Resource) =>
		Array.reduce(game.seats, 0, (sum, seat) => sum + seat.hand[resource])

	return cardsOf(resource => held(after, resource) - held(before, resource))
}

const flightsFor = (before: Game, after: Game, viewer: SeatId) =>
	flightsOf({
		before: Option.some(stageFor(before, viewer)),
		after: stageFor(after, viewer),
		action: Option.some({
			seat: "A",
			kind: "roll",
			auto: false,
			partner: Option.none(),
			resource: Option.none(),
			exchange: Option.some({ give: noCards, receive: rollPaid(before, after) }),
		}),
		version: 5,
	})

const seats = ["A", "B", "C"] as const

/** The same game at a table that hides its bank. */
const unseen = (game: Game) => Game.make({ ...game, rules: { ...game.rules, bankHidden: true } })

const gainOf = (before: Game, after: Game, seat: SeatId) => {
	const count = (game: Game) =>
		Option.getOrThrow(Array.findFirst(viewOf(game, "A").seats, ({ id }) => id === seat)).handCount

	return count(after) - count(before)
}

const everyDice: ReadonlyArray<Dice> = [
	[1, 1],
	[1, 2],
	[2, 2],
	[2, 3],
	[3, 3],
	[4, 4],
	[4, 5],
	[5, 5],
	[5, 6],
	[6, 6],
]

const cities: Game = Game.make({
	...rollGame,
	buildings: Array.map(rollGame.buildings, piece => ({ ...piece, kind: "city" as const })),
})

describe("the cards a roll pays", () => {
	for (const [name, game] of [
		["settlements", rollGame],
		["cities", cities],
	] as const)
		it(`fly one by one to every seat the engine paid for its ${name}, in every tab alike`, () => {
			for (const dice of everyDice) {
				const after = rolled(game, dice)
				const flights = flightsFor(game, after, "A")

				for (const seat of seats) {
					expect(arrivingAt({ flights, seat })).toHaveLength(gainOf(game, after, seat))
					expect(landedHand({ flights, seat })(viewOf(after, seat).own.hand)).toEqual(
						viewOf(game, seat).own.hand,
					)
				}

				expect(flightsFor(game, after, "C")).toEqual(flights)

				// Every tab can tell what the tiles owe without the bank's counts.
				for (const seat of seats)
					expect(flightsFor(unseen(game), unseen(after), seat)).toEqual(flights)
			}
		})

	it("leave only tiles with the number, and not the one the robber blocks", () => {
		const paying = flightsFor(rollGame, rolled(rollGame, [2, 2]), "A")
		const [first] = paying

		// The fixture board pays a four.
		if (first?.from.kind !== "hex") throw new Error("Expected a card from a tile")
		const { hex } = first.from
		const blocked = Game.make({ ...rollGame, robber: hex })

		expect(
			Array.filter(
				flightsFor(blocked, rolled(blocked, [2, 2]), "A"),
				({ from }) => from.kind === "hex" && from.hex === hex,
			),
		).toEqual([])
	})

	it("do not fly when the bank could not pay them", () => {
		const after = rolled(rollGame, [2, 2])
		const unpaid = stageFor(rollGame, "A")

		if (unpaid.kind !== "playing") throw new Error("Expected play")
		const next = stageFor(after, "A")

		if (next.kind !== "playing") throw new Error("Expected play")

		expect(
			flightsOf({
				before: Option.some(unpaid),
				after: { ...next, view: { ...next.view, bank: unpaid.view.bank } },
				action: Option.some({
					seat: "A",
					kind: "roll",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
				version: 5,
			}),
		).toEqual([])
	})

	it("fly only from the piles that could pay, when a hidden bank runs short of one", () => {
		const vertices = Array.map(cities.buildings, ({ vertex }) => vertex)

		// The tiles beside a city, with what they pay.
		const beside = Array.flatMap(cities.board.hexes, ({ id, face, vertices: corners }) =>
			face.terrain === "desert" || !Array.some(vertices, vertex => corners.includes(vertex))
				? []
				: [{ id, number: face.number, card: terrainResource[face.terrain] }],
		)

		const one = Array.getUnsafe(beside, 0)

		const other = Option.getOrThrow(
			Array.findFirst(beside, tile => tile.card !== one.card && tile.number !== one.number),
		)

		const twin = Option.getOrThrow(
			Array.findFirst(
				cities.board.hexes,
				({ id, face }) => id !== one.id && "number" in face && face.number === one.number,
			),
		)

		// The second tile trades numbers with the twin of the first, so one roll pays for both.
		const numbers = new Map([
			[other.id, one.number],
			[twin.id, other.number],
		])

		const game = holding(
			Game.make({
				...cities,
				board: {
					...cities.board,
					hexes: Array.map(cities.board.hexes, hex =>
						hex.face.terrain === "desert"
							? hex
							: {
									...hex,
									face: { ...hex.face, number: numbers.get(hex.id) ?? hex.face.number },
								},
					),
				},
			}),
			{ A: { [one.card]: 19 } },
		)

		const dice = Option.getOrThrow(
			Array.findFirst(everyDice, ([first, second]) => first + second === one.number),
		)

		const after = rolled(game, dice)
		const flights = flightsFor(game, after, "A")
		const cards = Array.map(flights, ({ card }) => card)

		expect(cards).toContain(other.card)
		expect(cards).not.toContain(one.card)

		for (const seat of seats) expect(flightsFor(unseen(game), unseen(after), seat)).toEqual(flights)
	})

	it("do not fly on a first view, or for a change the tab did not see happen", () => {
		const after = stageFor(rolled(rollGame, [2, 2]), "A")
		const common = { after, version: 5 }

		expect(
			flightsOf({
				...common,
				before: Option.none(),
				action: Option.some({
					seat: "A",
					kind: "roll",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual([])
		expect(
			flightsOf({
				...common,
				before: Option.some(stageFor(rollGame, "A")),
				action: Option.none(),
			}),
		).toEqual([])
	})
})

const placeFirst = (setup: Setup) => {
	const { progress } = projectSetup(setup)

	if (progress.kind === "complete") throw new Error("Setup ended early")

	const result = attemptPlacement({
		setup,
		attempt: {
			expected: progress.expected,
			seat: progress.seat,
			placement:
				progress.kind === "road"
					? { kind: "road", edge: Array.getUnsafe(progress.legalEdges, 0) }
					: { kind: "settlement", vertex: Array.getUnsafe(progress.legalVertices, 0) },
		},
	})

	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.setup
}

const hidesBank = (setup: Setup): Setup => ({
	...setup,
	rules: { ...setup.rules, bankHidden: true },
})

const setupStage = (setup: Setup): RoomSnapshot["stage"] => ({
	kind: "setup",
	viewer: "A",
	board: setup.board,
	view: projectPlacement({ setup, viewer: "A" }),
})

describe("the cards of a second settlement", () => {
	it("fly from the tiles round it as it is placed, and from no other placement", () => {
		let setup = createSetup({ board: rollGame.board, seatCount: 3, generation: 0 })
		const flown: Array<ReadonlyArray<Flight>> = []

		for (let step = 0; step < 11; step++) {
			const next = placeFirst(setup)

			flown.push(
				flightsOf({
					before: Option.some(setupStage(setup)),
					after: setupStage(next),
					action: Option.none(),
					version: step,
				}),
			)

			// A hidden bank changes nothing: every seat sees which settlement is a second one.
			expect(
				flightsOf({
					before: Option.some(setupStage(hidesBank(setup))),
					after: setupStage(hidesBank(next)),
					action: Option.none(),
					version: step,
				}),
			).toEqual(flown[step])

			const standing = Array.map(projectSetup(setup).settlements, ({ vertex }) => vertex)
			const flights = Array.getUnsafe(flown, step)

			if (flights.length > 0) {
				const { vertex } = Option.getOrThrow(
					Array.findFirst(projectSetup(next).settlements, item => !standing.includes(item.vertex)),
				)

				for (const { from } of flights)
					expect(
						Array.some(
							next.board.hexes,
							hex => from.kind === "hex" && hex.id === from.hex && hex.vertices.includes(vertex),
						),
					).toBe(true)
			}

			setup = next
		}

		// Two rounds of a settlement and a road each: only the second round's settlements pay.
		expect(Array.map(flown, flights => flights.length > 0)).toEqual([
			...Array.makeBy(6, () => false),
			true,
			false,
			true,
			false,
			true,
		])
	})
})

/** The game after seat `by` made the move that `find` picks from its own view. */
const moved = (game: Game, by: SeatId, find: (view: PlayerView) => TurnAttempt) => {
	const result = attemptTurn({ game, attempt: find(viewOf(game, by)) })

	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

type Move = { readonly before: Game; readonly after: Game; readonly action: LastAction }

const flightsAfter = ({ before, after, action }: Move, viewer: SeatId) =>
	flightsOf({
		before: Option.some(stageFor(before, viewer)),
		after: stageFor(after, viewer),
		action: Option.some(action),
		version: 5,
	})

/** Every tab sees the same cards leave, and without them every count is what it was, or less what was given. */
const settlesUp = (move: Move) => {
	const flights = flightsAfter(move, "A")

	// Whoever makes a move knows its cards, so a hidden bank changes nothing on their screen.
	expect(
		flightsAfter({ ...move, before: unseen(move.before), after: unseen(move.after) }, "A"),
	).toEqual(flights)

	for (const seat of seats) {
		expect(flightsAfter(move, seat)).toEqual(flights)

		const left = Array.filter(flights, ({ from }) => from.kind === "seat" && from.seat === seat)
		const old = viewOf(move.before, seat).own.hand

		expect(landedHand({ flights, seat })(viewOf(move.after, seat).own.hand)).toEqual(
			cardsOf(
				resource => old[resource] - Array.filter(left, ({ card }) => card === resource).length,
			),
		)
	}

	const drawn = Array.filter(flights, ({ from }) => from.kind === "bank")
	// Every bank here is in sight.
	const bankIn = (stage: typeof move.after) => Option.getOrThrow(viewOf(stage, "A").bank)
	const bank = bankIn(move.before)

	expect(landedBank(flights)(bankIn(move.after))).toEqual(
		cardsOf(
			resource => bank[resource] - Array.filter(drawn, ({ card }) => card === resource).length,
		),
	)

	return Array.map(flights, ({ card, from, to }) => ({ card, from, to }))
}

const seatA = { kind: "seat", seat: "A" } as const

const seatB = { kind: "seat", seat: "B" } as const

const bank = { kind: "bank" } as const

const holding = (game: Game, hands: Partial<Record<SeatId, Partial<CardVector>>>) =>
	Game.make({
		...game,
		seats: Array.map(game.seats, seat => ({
			...seat,
			hand: cardsOf(resource => hands[seat.id]?.[resource] ?? 0),
		})),
	})

describe("the cards a move gives away", () => {
	it("fly from the hand that discards them to the bank", () => {
		const before = rolled(holding(rollGame, { A: { wool: 5, ore: 3 }, B: { brick: 2 } }), [3, 4])

		const after = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "discarding") throw new Error("Expected a discard")

			return {
				kind: "discard",
				expected: turn.expected,
				cards: cardsOf(resource => ({ lumber: 0, wool: 3, grain: 0, brick: 0, ore: 1 })[resource]),
			}
		})

		expect(
			settlesUp({
				before,
				after,
				action: {
					seat: "A",
					kind: "discard",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.some({
						give: cardsOf(
							resource => ({ lumber: 0, wool: 3, grain: 0, brick: 0, ore: 1 })[resource],
						),
						receive: cardsOf(() => 0),
					}),
				},
			}),
		).toEqual([
			...Array.makeBy(3, () => ({ card: "wool", from: seatA, to: bank })),
			{ card: "ore", from: seatA, to: bank },
		])
	})

	it("go to their own piles of a hidden bank, on every screen", () => {
		const before = unseen(rolled(holding(rollGame, { A: { wool: 8 } }), [3, 4]))

		const after = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "discarding") throw new Error("Expected a discard")

			return {
				kind: "discard",
				expected: turn.expected,
				cards: cardsOf(resource => (resource === "wool" ? 4 : 0)),
			}
		})

		const move: Move = {
			before,
			after,
			action: {
				seat: "A",
				kind: "discard",
				auto: false,
				partner: Option.none(),
				resource: Option.none(),
				exchange: Option.some({
					give: cardsOf(resource => (resource === "wool" ? 4 : 0)),
					receive: cardsOf(() => 0),
				}),
			},
		}

		const sent = (viewer: SeatId) =>
			Array.map(flightsAfter(move, viewer), ({ card, from, to, faceDown }) => ({
				card,
				from,
				to,
				faceDown,
			}))

		for (const seat of seats)
			expect(sent(seat)).toEqual(
				Array.replicate({ card: "wool", from: seatA, to: bank, faceDown: false }, 4),
			)
	})

	it("fly both ways between the players of a trade", () => {
		const offered = offerGame()

		const before = moved(offered, "B", ({ turn }) => {
			if (turn.kind !== "responding") throw new Error("Expected an offer")

			return Option.getOrThrow(turn.accept)
		})

		const after = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "offering") throw new Error("Expected an answer")

			return Array.getUnsafe(turn.confirmations, 0)
		})

		expect(
			settlesUp({
				before,
				after,
				action: {
					seat: "A",
					kind: "confirm-trade",
					auto: false,
					partner: Option.some("B"),
					resource: Option.none(),
					exchange: Option.none(),
				},
			}),
		).toEqual([
			{ card: "brick", from: seatA, to: seatB },
			{ card: "ore", from: seatB, to: seatA },
		])
	})

	it("fly to the bank in a trade with it, and what it gives flies back", () => {
		const before = holding(purchaseGame(), { A: { grain: 4 } })

		const after = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "actions") throw new Error("Expected actions")

			// The fixture has no port, so the bank asks four for one.
			return Option.getOrThrow(
				Array.findFirst(turn.maritime, ({ terms }) => terms.receive.ore === 1),
			)
		})

		expect(
			settlesUp({
				before,
				after,
				action: {
					seat: "A",
					kind: "maritime",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.some({
						give: cardsOf(resource => (resource === "grain" ? 4 : 0)),
						receive: cardsOf(resource => (resource === "ore" ? 1 : 0)),
					}),
				},
			}),
		).toEqual([
			...Array.makeBy(4, () => ({ card: "grain", from: seatA, to: bank })),
			{ card: "ore", from: bank, to: seatA },
		])
	})

	it("fly to the bank for a piece or a development card", () => {
		const hands = { A: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 1 } }
		const before = holding(purchaseGame(), hands)

		const built = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "actions") throw new Error("Expected actions")

			return Option.getOrThrow(Array.findFirst(turn.builds, ({ target }) => target.kind === "road"))
		})

		expect(
			settlesUp({
				before,
				after: built,
				action: {
					seat: "A",
					kind: "build",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
			}),
		).toEqual([
			{ card: "lumber", from: seatA, to: bank },
			{ card: "brick", from: seatA, to: bank },
		])
	})

	it("pay for a development card, which flies from the pile and is named to its buyer alone", () => {
		const before = purchaseGame()

		const after = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "actions") throw new Error("Expected actions")

			return Option.getOrThrow(turn.buy)
		})

		const move = {
			before,
			after,
			action: {
				seat: "A",
				kind: "buy-development",
				auto: false,
				partner: Option.none(),
				resource: Option.none(),
				exchange: Option.none(),
			},
		} as const

		for (const viewer of seats)
			expect(
				Array.map(Array.take(flightsAfter(move, viewer), 3), ({ card, to }) => ({ card, to })),
			).toEqual(Array.map(["wool", "grain", "ore"], card => ({ card, to: bank })))

		expect(flightsAfter(move, "A").at(-1)).toMatchObject({
			card: "knight",
			from: { kind: "deck" },
			faceDown: true,
		})
		expect(flightsAfter(move, "B").at(-1)).toMatchObject({
			card: "unknown-development",
			faceDown: true,
		})
	})

	it("fly from the bank for a Year of Plenty", () => {
		const before = developmentGame({ card: "year-of-plenty", beforeRoll: false })

		const after = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "actions") throw new Error("Expected actions")

			return Option.getOrThrow(
				Array.findFirst(
					turn.plays,
					play => play.kind === "play-year-of-plenty" && play.cards.wool + play.cards.ore === 2,
				),
			)
		})

		const cards = settlesUp({
			before,
			after,
			action: {
				seat: "A",
				kind: "play-year-of-plenty",
				auto: false,
				partner: Option.none(),
				resource: Option.none(),
				exchange: Option.some({
					give: noCards,
					receive: cardsOf(resource => (resource === "wool" ? 2 : 0)),
				}),
			},
		})

		expect(cards).toHaveLength(2)

		for (const { from, to } of cards) expect({ from, to }).toEqual({ from: bank, to: seatA })
	})
})

/** What one tab sees leave: the card, whether it is face down, and whose hand it leaves. */
const seenBy = (move: Move, viewer: SeatId) =>
	Array.map(flightsAfter(move, viewer), ({ card, faceDown, from }) => ({ card, faceDown, from }))

describe("the cards one player takes from another", () => {
	it("are named by a theft only to the thief and its victim, and cross face down", () => {
		const before = victimGame()

		const asked = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "choosing-victim") throw new Error("Expected a victim")

			return Array.getUnsafe(turn.choices, 0)
		})

		const draw = Option.getOrThrow(projectDraw({ game: asked }))

		if (draw.kind !== "theft-pending") throw new Error("Expected a theft")

		const result = resolveTheft({
			game: asked,
			request: draw.request,
			cardIndex: TheftIndex.make(0),
		})

		if (result.kind !== "accepted") throw new Error(result.reason.kind)
		const after = result.game

		const victim = Option.getOrThrow(
			Array.findFirst(seats, seat => gainOf(before, after, seat) === -1),
		)

		const bystander = Option.getOrThrow(
			Array.findFirst(seats, seat => seat !== "A" && seat !== victim),
		)

		const move = {
			before,
			after,
			action: {
				seat: "A",
				kind: "choose-victim",
				auto: false,
				partner: Option.none(),
				resource: Option.none(),
				exchange: Option.none(),
			},
		} as const

		const stolen = Option.getOrThrow(
			Array.findFirst(
				Resource.literals,
				resource => viewOf(after, "A").own.hand[resource] > viewOf(before, "A").own.hand[resource],
			),
		)

		const from = { kind: "seat", seat: victim }

		expect(seenBy(move, "A")).toEqual([{ card: stolen, faceDown: true, from }])
		expect(seenBy(move, victim)).toEqual([{ card: stolen, faceDown: true, from }])
		expect(seenBy(move, bystander)).toEqual([{ card: "unknown", faceDown: true, from }])
	})

	it("fly from every hand a Monopoly empties, face up for every seat", () => {
		const before = holding(developmentGame({ card: "monopoly", beforeRoll: false }), {
			B: { ore: 2, wool: 1 },
			C: { grain: 1 },
		})

		const after = moved(before, "A", ({ turn }) => {
			if (turn.kind !== "actions") throw new Error("Expected actions")

			return Option.getOrThrow(
				Array.findFirst(
					turn.plays,
					play => play.kind === "play-monopoly" && play.resource === "ore",
				),
			)
		})

		const move = {
			before,
			after,
			action: {
				seat: "A",
				kind: "play-monopoly",
				auto: false,
				partner: Option.none(),
				resource: Option.some("ore" as const),
				exchange: Option.none(),
			},
		} as const

		const both = Array.makeBy(2, () => ({ card: "ore", faceDown: false, from: seatB }))

		// Its player names the resource aloud, so a seat that held none of it sees it too.
		for (const viewer of seats) expect(seenBy(move, viewer)).toEqual(both)
	})
})

describe("the plaque of an award", () => {
	/** The table with the Longest Road at `holder`, or by the bank. */
	const heldBy = (holder: Option.Option<SeatId>): RoomStage => {
		const stage = stageFor(rollGame, "A")

		if (stage.kind !== "playing") throw new Error("Expected play")

		return {
			...stage,
			view: {
				...stage.view,
				seats: Array.map(stage.view.seats, seat => ({
					...seat,
					longestRoad: Option.contains(holder, seat.id),
				})),
			},
		}
	}

	const flown = (from: Option.Option<SeatId>, to: Option.Option<SeatId>) => {
		const before = heldBy(from)

		return Array.map(
			flightsOf({
				before: Option.some(before),
				after: heldBy(to),
				action: Option.some({
					seat: "A",
					kind: "build",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
				version: 5,
			}),
			({ card, from, to }) => ({ card, from, to }),
		)
	}

	const card = "longest-road"

	it("goes from the bank to its first holder, on to the next, and back when nobody holds it", () => {
		const [a, b] = [Option.some("A" as const), Option.some("B" as const)]

		expect(flown(Option.none(), a)).toEqual([{ card, from: bank, to: seatA }])
		expect(flown(a, b)).toEqual([{ card, from: seatA, to: seatB }])
		expect(flown(b, Option.none())).toEqual([{ card, from: seatB, to: bank }])
		expect(flown(b, b)).toEqual([])
	})
})
