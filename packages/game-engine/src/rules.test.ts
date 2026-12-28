import { createBaseBoard, type VertexId } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { completeFixtureSetup, createInitializedFixtureGame } from "./deck-fixture"
import { standardDeck } from "./game"
import {
	attemptTurn,
	createSetup,
	Game,
	GameRules,
	pileSize,
	projectFor,
	projectPlacement,
	resolveRoll,
	ruleLimits,
	type SeatId,
	Setup,
	SetupGeneration,
	standardRules,
	startGame,
	type TurnResult,
	withRules,
} from "./index"
import { actingView } from "./view-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const generation = SetupGeneration.make(0)

const base = createInitializedFixtureGame({ board, seatCount: 3, generation })

const empty = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

/** A record as it was stored before it had rules. */
const older = Str.replaceAll(/,?"rules":\{[^{}]*\}/g, "")

const accept = (result: TurnResult) => {
	// A rejected fixture action must abort the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

const afterRoll = (activity: "ready" | "moving-robber") => ({
	kind: "running" as const,
	remaining: standardDeck(),
	turn: {
		seat: "A" as const,
		timing: { kind: "after-roll" as const, dice: [3, 4] as const },
		actionCardUsed: false,
	},
	activity:
		activity === "ready"
			? { kind: "ready" as const, offer: Option.none() }
			: { kind: "moving-robber" as const, cause: "seven" as const },
})

const publicPoints = (game: Game, seat: SeatId) =>
	Option.getOrThrow(Array.findFirst(actingView(game).seats, ({ id }) => id === seat)).points

describe("the limits of the rules", () => {
	const accepts = Schema.is(GameRules)

	it("takes each number from its least to its most, whole only", () => {
		for (const rule of ["pointsToWin", "cardLimit"] as const) {
			const { minimum, maximum } = ruleLimits[rule]

			for (const [value, good] of [
				[minimum, true],
				[maximum, true],
				[minimum - 1, false],
				[maximum + 1, false],
				[minimum + 0.5, false],
			] as const)
				expect(accepts({ ...standardRules, [rule]: value })).toBe(good)
		}
	})

	it("reads a setup and a game stored before tables chose their rules as the usual game", () => {
		const setup = createSetup({ board, seatCount: 3, generation })
		const storedSetup = Setup.pipe(Schema.toCodecJson, Schema.fromJsonString)
		const storedGame = Game.pipe(Schema.toCodecJson, Schema.fromJsonString)
		const oldSetup = older(Schema.encodeSync(storedSetup)(setup))
		const oldGame = older(Schema.encodeSync(storedGame)(base))

		expect(oldSetup + oldGame).not.toContain('"rules"')
		expect(Schema.decodeSync(storedSetup)(oldSetup)).toEqual(setup)
		expect(Schema.decodeSync(storedGame)(oldGame)).toEqual(base)
	})
})

describe("points to win", () => {
	/** Seat A may build a city, its third point, in a game to `pointsToWin`. */
	const toCity = (pointsToWin: number) => {
		const game = Game.make({
			...base,
			rules: { ...standardRules, pointsToWin },
			progress: afterRoll("ready"),
			seats: Array.map(base.seats, seat =>
				seat.id === "A" ? { ...seat, hand: { ...empty, grain: 2, ore: 3 } } : seat,
			),
		})

		const { turn } = actingView(game)

		// The seat is mid-turn and can pay for a city.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		const city = Option.getOrThrow(
			Array.findFirst(turn.builds, ({ target }) => target.kind === "city"),
		)

		return accept(attemptTurn({ game, attempt: city }))
	}

	it("ends the game at the table's number, and not a point before it", () => {
		expect(toCity(3).progress).toMatchObject({ kind: "finished", winner: "A" })
		expect(toCity(4).progress.kind).toBe("running")
		expect(toCity(standardRules.pointsToWin).progress.kind).toBe("running")
	})
})

describe("the card limit", () => {
	const sevenWith = (cardLimit: number, cards: number) => {
		const game = Game.make({
			...base,
			rules: { ...standardRules, cardLimit },
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: seat.id === "B" ? { ...empty, wool: cards } : empty,
			})),
		})

		const { turn } = actingView(game)

		// Play starts before seat A's roll.
		if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
		const asked = accept(attemptTurn({ game, attempt: turn.roll }))

		// The roll waits for its dice.
		if (asked.progress.kind !== "running" || asked.progress.activity.kind !== "roll-pending")
			throw new Error("Expected a pending roll")

		return accept(
			resolveRoll({ game: asked, request: asked.progress.activity.request, dice: [3, 4] }),
		)
	}

	it("lets a hand of exactly the limit through a seven, and halves one card more", () => {
		for (const limit of [
			ruleLimits.cardLimit.minimum,
			standardRules.cardLimit,
			ruleLimits.cardLimit.maximum,
		]) {
			expect(actingView(sevenWith(limit, limit)).phase.kind).toBe("moving-robber")

			const over = projectFor({ game: sevenWith(limit, limit + 1), viewer: "B" })
			expect(over.phase).toMatchObject({ kind: "discarding", owing: ["B"] })
			expect(over.turn).toMatchObject({ required: Math.floor((limit + 1) / 2) })
		}
	})
})

describe("the friendly robber", () => {
	/** Seat A is to move the robber, and the others hold a card each. Seat B shows `points`. */
	const moving = (friendlyRobber: boolean, points: 2 | 3) => {
		const upgraded = Option.getOrThrow(
			Array.findFirst(base.buildings, ({ seat }) => seat === "B"),
		).vertex

		return Game.make({
			...base,
			rules: { ...standardRules, friendlyRobber },
			progress: afterRoll("moving-robber"),
			buildings: Array.map(base.buildings, building =>
				points === 3 && building.vertex === upgraded
					? { ...building, kind: "city" as const }
					: building,
			),
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: seat.id === "A" ? empty : { ...empty, brick: 1 },
			})),
		})
	}

	/** Every seat a move of the robber leads to a theft from, straight away or by choice. */
	const robbed = (game: Game) => {
		const { turn } = actingView(game)

		// The fixture leaves seat A to move the robber.
		if (turn.kind !== "moving-robber") throw new Error("Expected a robber move")

		return new Set(
			Array.flatMap(turn.moves, attempt => {
				const { progress } = accept(attemptTurn({ game, attempt }))

				if (progress.kind !== "running") return []

				if (progress.activity.kind === "theft-pending") return [progress.activity.request.victim]

				if (progress.activity.kind !== "choosing-victim") return []
				const choosing = actingView(accept(attemptTurn({ game, attempt }))).turn

				return choosing.kind === "choosing-victim"
					? Array.map(choosing.choices, ({ victim }) => victim)
					: []
			}),
		)
	}

	/** Whether the robber may still be put on a tile of `vertex`. */
	const reaches = (game: Game, vertex: VertexId) => {
		const { turn } = actingView(game)

		return (
			turn.kind === "moving-robber" &&
			Array.some(turn.moves, ({ target }) =>
				Array.some(game.board.hexes, hex => hex.id === target.hex && hex.vertices.includes(vertex)),
			)
		)
	}

	it("robs only a seat that shows three points", () => {
		expect(robbed(moving(false, 2))).toEqual(new Set(["B", "C"]))
		expect(robbed(moving(true, 2))).toEqual(new Set())
		expect(robbed(moving(true, 3))).toEqual(new Set(["B"]))
	})

	it("goes to no hex of a seat that shows two points, whoever else is there", () => {
		for (const points of [2, 3] as const) {
			const game = moving(true, points)

			for (const { seat, vertex } of game.buildings)
				if (seat !== "B" || points === 2) expect(reaches(game, vertex)).toBe(false)

			const { turn } = actingView(game)

			// The fixture leaves seat A to move the robber.
			if (turn.kind !== "moving-robber") throw new Error("Expected a robber move")
			const move = Array.getUnsafe(turn.moves, 0)

			for (const { id, vertices } of game.board.hexes) {
				const beside = Array.filter(game.buildings, ({ vertex }) => vertices.includes(vertex))
				const guarded = Array.some(beside, ({ seat }) => publicPoints(game, seat) < 3)

				if (!guarded) continue

				expect(
					attemptTurn({ game, attempt: { ...move, target: { kind: "hex", hex: id } } }),
				).toEqual({ kind: "rejected", reason: { kind: "invalid-hex" } })
			}
		}

		expect(
			Array.some(moving(true, 3).buildings, ({ seat, vertex }) =>
				seat === "B" ? reaches(moving(true, 3), vertex) : false,
			),
		).toBe(true)
	})

	describe("with every other hex beside a seat it spares", () => {
		type Hexes = ReadonlyArray<Game["board"]["hexes"][number]>

		const edgesAt = (vertex: VertexId) =>
			Array.filter(board.edges, ({ vertices }) => vertices.includes(vertex))

		/** At most `most` corners, no two of them neighbours, that touch all of `hexes`. */
		const covering = (
			hexes: Hexes,
			most: number,
			taken: ReadonlyArray<VertexId>,
		): Option.Option<ReadonlyArray<VertexId>> =>
			Option.match(Array.head(hexes), {
				onNone: () => Option.some(taken),
				onSome: next =>
					hexes.length > most * 3
						? Option.none()
						: Array.findFirst(next.vertices, vertex =>
								Array.some(edgesAt(vertex), ({ vertices }) =>
									Array.some(vertices, end => taken.includes(end)),
								)
									? Option.none()
									: covering(
											Array.filter(hexes, ({ vertices }) => !vertices.includes(vertex)),
											most - 1,
											[...taken, vertex],
										),
							),
			})

		const four = createInitializedFixtureGame({ board, seatCount: 4, generation })

		const corners = Option.getOrThrow(
			covering(
				Array.filter(board.hexes, ({ id }) => id !== four.robber),
				8,
				[],
			),
		)

		const seatAt = (index: number) =>
			// Two settlements each at most, so every seat shows fewer than three points.
			Array.getUnsafe(["A", "B", "C", "D"] as const, index % 4)

		const full = Game.make({
			...four,
			rules: { ...standardRules, friendlyRobber: true },
			buildings: Array.map(corners, (vertex, index) => ({
				...Array.getUnsafe(four.buildings, 0),
				vertex,
				seat: seatAt(index),
			})),
			roads: Array.map(corners, (vertex, index) => ({
				seat: seatAt(index),
				edge: Array.getUnsafe(edgesAt(vertex), 0).id,
			})),
		})

		const rollSeven = (game: Game) => {
			const { turn } = actingView(game)

			// The fixture leaves seat A to roll.
			if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
			const pending = accept(attemptTurn({ game, attempt: turn.roll }))

			// A roll always waits for its dice.
			if (pending.progress.kind !== "running" || pending.progress.activity.kind !== "roll-pending")
				throw new Error("Expected dice")

			return accept(
				resolveRoll({ game: pending, request: pending.progress.activity.request, dice: [3, 4] }),
			)
		}

		const holding = (game: Game, wool: number) =>
			Game.make({
				...game,
				seats: Array.map(game.seats, seat => ({
					...seat,
					hand: seat.id === "B" ? { ...empty, wool } : empty,
				})),
			})

		it("leaves the robber where it is, and the turn goes on after a seven", () => {
			const after = rollSeven(holding(full, 1))

			expect(actingView(after).phase).toMatchObject({ kind: "actions", seat: "A" })
			expect(after.robber).toBe(full.robber)
			expect(after.seats).toEqual(holding(full, 1).seats)
		})

		it("goes on after the last discard", () => {
			const owing = rollSeven(holding(full, 8))
			const { turn } = projectFor({ game: owing, viewer: "B" })

			// Eight cards are over the usual limit.
			if (turn.kind !== "discarding") throw new Error("Expected a discard")

			const after = accept(
				attemptTurn({
					game: owing,
					attempt: { kind: "discard", expected: turn.expected, cards: { ...empty, wool: 4 } },
				}),
			)

			expect(actingView(after).phase).toMatchObject({ kind: "actions", seat: "A" })
			expect(after.robber).toBe(full.robber)
		})

		it("still counts a Knight, and the seat goes on to roll", () => {
			const game = Game.make({
				...full,
				progress: {
					kind: "running",
					remaining: standardDeck().slice(1),
					turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
					activity: { kind: "ready", offer: Option.none() },
				},
				seats: Array.map(full.seats, seat =>
					seat.id === "A"
						? { ...seat, development: { ...seat.development, ready: standardDeck().slice(0, 1) } }
						: seat,
				),
			})

			const { turn } = actingView(game)

			// The fixture leaves seat A to roll.
			if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")

			const knight = Option.getOrThrow(
				Array.findFirst(turn.plays, ({ kind }) => kind === "play-knight"),
			)

			const after = accept(attemptTurn({ game, attempt: knight }))

			expect(actingView(after).phase).toEqual({ kind: "awaiting-roll", seat: "A" })
			expect(after.seats[0]?.development.played).toEqual(["knight"])
			expect(after.robber).toBe(full.robber)
		})
	})

	it("counts only the points a seat shows, so a hidden card gives nothing away", () => {
		const game = moving(true, 2)

		const hiding = Game.make({
			...game,
			progress: {
				...afterRoll("moving-robber"),
				remaining: Array.filter(standardDeck(), kind => kind !== "victory-point"),
			},
			seats: Array.map(game.seats, seat =>
				seat.id === "B"
					? {
							...seat,
							development: {
								...seat.development,
								ready: Array.filter(standardDeck(), kind => kind === "victory-point"),
							},
						}
					: seat,
			),
		})

		expect(publicPoints(hiding, "B")).toBe(2)
		expect(robbed(hiding)).toEqual(new Set())
	})
})

describe("a hidden bank", () => {
	const hidden = { ...standardRules, bankHidden: true }

	it("shows how thick each pile is, a quarter of a full one at a time", () => {
		const sizes = (pile: "ore" | "development", counts: ReadonlyArray<number>) =>
			Array.map(counts, count => pileSize({ pile, count }))

		expect(sizes("ore", [0, 1, 4, 5, 9, 10, 14, 15, 19])).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4])
		expect(sizes("development", [0, 1, 6, 7, 12, 13, 18, 19, 25])).toEqual([
			0, 1, 1, 2, 2, 3, 3, 4, 4,
		])
	})

	it("shows no seat what the bank holds, while placing and in play", () => {
		const open = createSetup({ board, seatCount: 3, generation })
		const closed = withRules(hidden)(open)
		const game = Game.make({ ...base, rules: hidden })

		for (const viewer of ["A", "B", "C"] as const) {
			for (const [shown, unseen] of [
				[projectPlacement({ setup: open, viewer }), projectPlacement({ setup: closed, viewer })],
				[projectFor({ game: base, viewer }), projectFor({ game, viewer })],
			] as const) {
				expect(Option.isSome(shown.bank)).toBe(true)
				expect(shown.deck).toEqual(Option.some(25))
				expect(unseen.bank).toEqual(Option.none())
				expect(unseen.deck).toEqual(Option.none())
				expect(unseen.piles).toEqual(shown.piles)
			}
		}
	})

	it("offers a Year of Plenty that does not tell one card of a pile from two", () => {
		const plenties = (rules: GameRules, ore: number) => {
			const { progress } = base

			if (progress.kind !== "running") throw new Error("Expected a running game")

			const game = Game.make({
				...base,
				rules,
				seats: Array.map(base.seats, seat => ({
					...seat,
					hand: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: seat.id === "B" ? 19 - ore : 0 },
					development:
						seat.id === "A"
							? { ...seat.development, ready: ["year-of-plenty" as const] }
							: seat.development,
				})),
				progress: {
					...progress,
					remaining: Array.remove(progress.remaining, progress.remaining.indexOf("year-of-plenty")),
				},
			})

			const { turn } = projectFor({ game, viewer: "A" })

			if (turn.kind !== "awaiting-roll") throw new Error("Expected seat A to roll")

			const cards = Array.flatMap(turn.plays, play =>
				play.kind === "play-year-of-plenty" ? [play.cards] : [],
			)

			const twoOre = Array.findFirst(
				turn.plays,
				play => play.kind === "play-year-of-plenty" && play.cards.ore === 2,
			)

			return {
				cards,
				outcome: Option.map(twoOre, attempt => attemptTurn({ game, attempt }).kind),
			}
		}

		// In sight, the bank says which plays it cannot pay.
		expect(plenties(standardRules, 1).cards).toHaveLength(14)
		expect(plenties(standardRules, 2).cards).toHaveLength(15)

		expect(plenties(hidden, 1).cards).toEqual(plenties(hidden, 2).cards)
		expect(plenties(hidden, 1).outcome).toEqual(Option.some("rejected"))
		expect(plenties(hidden, 2).outcome).toEqual(Option.some("accepted"))

		// Every seat sees an empty pile.
		expect(plenties(hidden, 0).cards).toEqual(plenties(standardRules, 0).cards)
	})
})

it("carries the rules of a setup into its game", () => {
	const chosen = { pointsToWin: 12, cardLimit: 9, friendlyRobber: true, bankHidden: true }

	const setup = completeFixtureSetup(
		withRules(chosen)(createSetup({ board, seatCount: 3, generation })),
	)

	expect(Result.getOrThrow(startGame({ setup })).rules).toEqual(chosen)
})
