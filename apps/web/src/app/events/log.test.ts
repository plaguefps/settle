import type { LastAction, RoomStage } from "@settle/protocol"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	type Dice,
	Game,
	projectDraw,
	projectFor,
	projectPlacement,
	resolveRoll,
	resolveTheft,
	type SeatId,
	type Setup,
	TheftIndex,
	type TurnAttempt,
} from "@settle/game-engine"
import { standardColors } from "@settle/protocol"
import { Array, Option, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../../../test/fixtures/development-fixture"
import { completedSetup, purchaseGame } from "../../../test/fixtures/game-fixture"
import {
	colorName,
	frameOf,
	offerGame,
	robberGame,
	rollGame,
	victimGame,
} from "../../../test/fixtures/room-fixture"
import { cardsOf, noCards, totalOf } from "../../lib/cards"
import { formatCards } from "../../lib/wording"
import { logNames, peopleOf } from "../people"
import {
	absenceLines,
	appendLog,
	describeChange,
	line,
	lineText,
	type LogLine,
	logLimit,
	waitsOnViewer,
} from "./log"

const viewers = ["A", "B", "C"] as const

/** A table of guests and bots, which a log names by colour. */
const guests = peopleOf({ code: Option.none(), profiles: [], bots: [], colors: standardColors })

/** Lines as `viewer`, a guest, hears them. */
const sentences = (viewer: SeatId) => (lines: ReadonlyArray<LogLine>) =>
	Array.map(lines, lineText(logNames(viewer)(guests)))

const playing = (game: Game, viewer: SeatId) => frameOf({ game, viewer, version: 5 }).stage

const placing = (setup: Setup, viewer: SeatId): RoomStage => ({
	kind: "setup",
	viewer,
	board: setup.board,
	view: projectPlacement({ setup, viewer }),
})

type ToldInput = {
	readonly before: RoomStage
	readonly after: RoomStage
	readonly action: Option.Option<LastAction>
	readonly absent: ReadonlyArray<SeatId>
}

const told = ({ before, after, action, absent }: ToldInput) =>
	sentences(after.viewer)(describeChange({ before: Option.some(before), after, action, absent }))

/** The game after `attempt`, with the theft it may leave resolved. */
const played = (game: Game, attempt: TurnAttempt) => {
	const result = attemptTurn({ game, attempt })

	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)
	const draw = projectDraw({ game: result.game })

	if (Option.isNone(draw) || draw.value.kind !== "theft-pending") return result.game

	const drawn = resolveTheft({
		game: result.game,
		request: draw.value.request,
		cardIndex: TheftIndex.make(0),
	})

	// The draw answers its own pending request.
	if (drawn.kind !== "accepted") throw new Error(drawn.reason.kind)

	return drawn.game
}

type LoggedAttempt = TurnAttempt & { readonly kind: LastAction["kind"] }

/** What each viewer's log says of one seat's move. */
const linesOf = (game: Game, attempt: LoggedAttempt) => {
	const after = played(game, attempt)

	return {
		after,
		lines: Array.map(viewers, viewer =>
			told({
				before: playing(game, viewer),
				after: playing(after, viewer),
				action: Option.some({
					seat: "A",
					kind: attempt.kind,
					auto: false,
					partner: Option.none(),
					resource:
						attempt.kind === "play-monopoly" ? Option.some(attempt.resource) : Option.none(),
					exchange: attempt.kind === "maritime" ? Option.some(attempt.terms) : Option.none(),
				}),
				absent: [],
			}),
		),
	}
}

const pieces = { settlement: "Settlement", road: "Road" } as const

/** Anything that names a place on the board: an id, or the engine's word for one. */
const place = /[veh]:-?\d|vertex|edge|hex/i

describe("the game log", () => {
	it("says who built what, as the viewer's You or another's seat, and never where", () => {
		const { placements, board } = completedSetup(3)
		let setup = createSetup({ board, seatCount: 3, generation: 0 })
		const lines: Array<string> = []

		for (const placement of placements) {
			const { progress } = projectPlacement({ setup, viewer: "A" })
			// The completed setup's own placements are legal in order, whoever makes them.
			const seat = progress.kind === "complete" ? "A" : progress.seat
			const view = projectPlacement({ setup, viewer: seat }).progress

			// The seat that must place reads its own token.
			if (view.kind !== "settlement" && view.kind !== "road") throw new Error("Expected a step")

			const result = attemptPlacement({
				setup,
				attempt: { expected: view.expected, seat, placement },
			})

			// A rejected fixture action must abort the test.
			if (result.kind !== "accepted") throw new Error(result.reason.kind)

			const said = told({
				before: placing(setup, "A"),
				after: placing(result.setup, "A"),
				action: Option.none(),
				absent: [],
			})

			expect(Array.getUnsafe(said, 0)).toBe(
				`${seat === "A" ? "You" : colorName(seat)} placed a ${pieces[placement.kind]}`,
			)
			lines.push(...said)
			setup = result.setup
		}

		expect(Array.join(lines, "\n")).not.toMatch(place)
		// Each second settlement pays its owner at once, as every tab sees.
		expect(Array.filter(lines, Str.includes(" got "))).toEqual(
			Array.map(
				["C", "B", "A"] as const,
				seat =>
					`${called("A", seat)} got ${formatCards(projectPlacement({ setup, viewer: seat }).own.hand)}`,
			),
		)
	})

	it("names no place for any piece, robber move or theft of a turn", () => {
		const game = purchaseGame()
		const { turn } = projectFor({ game, viewer: "A" })

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		for (const [kind, said] of [
			["road", "placed a Road"],
			["city", "built a City"],
		] as const) {
			const attempt = Option.getOrThrow(
				Array.findFirst(turn.builds, ({ target }) => target.kind === kind),
			)

			expect(linesOf(game, attempt).lines).toEqual([
				[`You ${said}`],
				[`Red ${said}`],
				[`Red ${said}`],
			])
		}

		const robber = robberGame()
		const moving = projectFor({ game: robber, viewer: "A" }).turn

		// Abort the test when the fixture does not reach the required state.
		if (moving.kind !== "moving-robber") throw new Error("Expected the robber")

		const said = Array.flatMap(moving.moves, move => {
			const { after, lines } = linesOf(robber, move)
			const next = projectFor({ game: after, viewer: "A" }).turn

			return [
				...Array.flatten(lines),
				...(next.kind === "choosing-victim"
					? Array.flatMap(next.choices, choice => Array.flatten(linesOf(after, choice).lines))
					: []),
			]
		})

		expect(said).toContain("You moved the robber")
		expect(said).toContain("Red moved the robber")
		expect(Array.filter(said, line => / stole /.test(line)).length).toBeGreaterThan(0)
		expect(Array.join(said, "\n")).not.toMatch(place)
	})

	it("says the robber moved, then whom it robbed, when one move does both", () => {
		const base = robberGame()

		const game = Game.make({
			...base,
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: seat.id === "B" ? 2 : 0 },
			})),
		})

		const { turn } = projectFor({ game, viewer: "A" })

		// Abort the test when the fixture does not reach the required state.
		if (turn.kind !== "moving-robber") throw new Error("Expected the robber")

		const thefts = Array.filter(
			Array.map(turn.moves, move => linesOf(game, move).lines),
			lines => Array.some(Array.flatten(lines), line => / stole /.test(line)),
		)

		expect(thefts.length).toBeGreaterThan(0)

		for (const lines of thefts)
			expect(lines).toEqual([
				["You moved the robber", "You stole 1 ore from Blue"],
				["Red moved the robber", "Red stole 1 ore from you"],
				["Red moved the robber", "Red stole a card from Blue"],
			])
	})

	it("names a bought card to its buyer alone", () => {
		const game = purchaseGame()
		const { turn } = projectFor({ game, viewer: "A" })

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		expect(linesOf(game, Option.getOrThrow(turn.buy)).lines).toEqual([
			["You bought a Knight"],
			["Red bought a development card"],
			["Red bought a development card"],
		])
	})

	it("tells the thief and its victim which card moved, and nobody else", () => {
		const game = victimGame()
		const { turn } = projectFor({ game, viewer: "A" })

		// Abort the test when the fixture does not reach the required state.
		if (turn.kind !== "choosing-victim") throw new Error("Expected a victim choice")
		const choice = Option.getOrThrow(Array.head(turn.choices))
		const { lines } = linesOf(game, choice)

		Array.forEach(lines, (said, index) => {
			const viewer = Array.getUnsafe(viewers, index)
			const thief = viewer === "A" ? "You" : "Red"
			const victim = viewer === choice.victim ? "you" : colorName(choice.victim)
			const told = viewer === "A" || viewer === choice.victim

			expect(said).toHaveLength(1)
			expect(Array.getUnsafe(said, 0)).toMatch(
				new RegExp(
					`^${thief} stole ${told ? "1 (lumber|wool|grain|brick|ore)" : "a card"} from ${victim}$`,
				),
			)
		})
	})

	it("says to every seat how many cards a Monopoly took from whom", () => {
		const base = developmentGame({ card: "monopoly", beforeRoll: false })

		const game = Game.make({
			...base,
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: { ...seat.hand, ore: seat.id === "B" ? 4 : 0 },
			})),
		})

		const { turn } = projectFor({ game, viewer: "A" })

		// Abort the test if the fixture offers no ore monopoly.
		const ore = Option.getOrThrow(
			Array.findFirst(
				turn.kind === "actions" ? turn.plays : [],
				play => play.kind === "play-monopoly" && play.resource === "ore",
			),
		)

		expect(linesOf(game, ore).lines).toEqual([
			["You played Monopoly on ore", "You took 4 ore from Blue"],
			["Red played Monopoly on ore", "Red took 4 ore from you"],
			["Red played Monopoly on ore", "Red took 4 ore from Blue"],
		])
	})

	it("keeps the newest lines, each with an id of its own", () => {
		const full = appendLog(Array.makeBy(logLimit, index => line(`line ${index}`)))([])
		const next = appendLog([line("one more")])(full)

		expect(next).toHaveLength(logLimit)
		expect(Array.getUnsafe(next, 0)).toEqual({ id: 1, parts: line("line 1") })
		expect(next.at(-1)).toEqual({ id: logLimit, parts: line("one more") })
	})
})

describe("moves the room made", () => {
	const before = playing(rollGame, "B")

	const moved = (action: LastAction, absent: ReadonlyArray<SeatId>) =>
		told({ before, after: before, action: Option.some(action), absent })

	it("says when a clock ran out, and nothing of a turn its player ended", () => {
		expect(
			moved(
				{
					seat: "A",
					kind: "end-turn",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				[],
			),
		).toEqual(["Red ran out of time"])
		expect(
			moved(
				{
					seat: "A",
					kind: "end-turn",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				[],
			),
		).toEqual([])
	})

	it("marks a move a bot made for an absent seat, and not a bot seat's own", () => {
		expect(
			moved(
				{
					seat: "A",
					kind: "buy-development",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				["A"],
			),
		).toEqual(["Red bought a development card (played by a bot)"])
		expect(
			moved(
				{
					seat: "A",
					kind: "buy-development",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				[],
			),
		).toEqual(["Red bought a development card"])
	})

	it("tells an offer that ran out of time from one that was cancelled or declined", () => {
		const offered = playing(offerGame(), "C")

		// Seat A's offer is open.
		if (offered.kind !== "playing" || offered.view.phase.kind !== "actions")
			throw new Error("Expected an open offer")

		const closed = {
			...offered,
			view: { ...offered.view, phase: { ...offered.view.phase, offer: Option.none() } },
		}

		const lines = (action: LastAction, absent: ReadonlyArray<SeatId>) =>
			told({ before: offered, after: closed, action: Option.some(action), absent })

		expect(
			lines(
				{
					seat: "A",
					kind: "close-trade",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				[],
			),
		).toEqual(["The offer ran out of time"])
		expect(
			lines(
				{
					seat: "A",
					kind: "close-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				[],
			),
		).toEqual(["Red cancelled the offer"])
		expect(
			lines(
				{
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				[],
			),
		).toEqual(["Blue declined", "Everyone declined the offer"])
		expect(
			lines(
				{
					seat: "B",
					kind: "respond-trade",
					auto: true,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				},
				["B"],
			),
		).toEqual(["Blue declined (played by a bot)", "Everyone declined the offer"])
	})

	it("logs live response updates, replaced offers, and waitsOnViewer transitions", () => {
		const offered = offerGame()

		expect(waitsOnViewer(playing(offered, "A"))).toBe(false)
		expect(waitsOnViewer(playing(offered, "B"))).toBe(true)
		expect(waitsOnViewer(playing(offered, "C"))).toBe(true)

		const turnB = projectFor({ game: offered, viewer: "B" }).turn

		if (turnB.kind !== "responding") throw new Error("Expected responding")

		const countered = played(offered, {
			kind: "respond-trade",
			expected: Option.getOrThrow(turnB.counter),
			response: {
				kind: "countered",
				terms: {
					give: { lumber: 0, wool: 0, grain: 0, brick: 2, ore: 0 },
					receive: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 },
				},
			},
		})

		expect(waitsOnViewer(playing(countered, "A"))).toBe(true)
		expect(waitsOnViewer(playing(countered, "B"))).toBe(false)
		expect(waitsOnViewer(playing(countered, "C"))).toBe(true)

		expect(
			told({
				before: playing(offered, "A"),
				after: playing(countered, "A"),
				action: Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
				absent: [],
			}),
		).toEqual(["Blue countered: 2 brick for 1 ore"])

		const turnA = projectFor({ game: countered, viewer: "A" }).turn

		if (turnA.kind !== "offering") throw new Error("Expected offering")

		const replaced = played(countered, {
			kind: "propose-trade",
			expected: Option.getOrThrow(turnA.replace),
			terms: {
				give: { lumber: 1, wool: 0, grain: 0, brick: 0, ore: 0 },
				receive: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 },
			},
		})

		expect(
			told({
				before: playing(countered, "B"),
				after: playing(replaced, "B"),
				action: Option.some({
					seat: "A",
					kind: "propose-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
				absent: [],
			}),
		).toEqual(["Red offered 1 lumber for 1 ore"])
	})

	it("names the partner of a trade when several seats accepted the same offer", () => {
		const base = offerGame()

		const accepts = (game: Game, viewer: "B" | "C") => {
			const { turn } = projectFor({ game, viewer })

			if (turn.kind !== "responding") throw new Error("Expected responding")

			return played(game, Option.getOrThrow(turn.accept))
		}

		const both = accepts(
			accepts(
				Game.make({
					...base,
					seats: Array.map(base.seats, seat =>
						seat.id === "C"
							? { ...seat, hand: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 } }
							: seat,
					),
				}),
				"B",
			),
			"C",
		)

		const { turn } = projectFor({ game: both, viewer: "A" })

		if (turn.kind !== "offering") throw new Error("Expected offering")

		const closed = played(
			both,
			Option.getOrThrow(Array.findFirst(turn.confirmations, each => each.partner === "C")),
		)

		const lines = Array.map(viewers, viewer =>
			told({
				before: playing(both, viewer),
				after: playing(closed, viewer),
				action: Option.some({
					seat: "A",
					kind: "confirm-trade",
					auto: false,
					partner: Option.some("C"),
					resource: Option.none(),
					exchange: Option.none(),
				}),
				absent: [],
			}),
		)

		expect(lines).toEqual([
			["You traded 1 brick for 1 ore with Orange"],
			["Red traded 1 brick for 1 ore with Orange"],
			["Red traded 1 brick for 1 ore with you"],
		])
	})

	it("says when a seat became inactive and when its player came back", () => {
		expect(sentences("B")(absenceLines({ before: ["A"], after: ["C"] }))).toEqual([
			"Orange became inactive; a bot plays for now",
			"Red came back",
		])
	})
})

/** Seat A's roll of `dice` from `game`. */
const rolled = (game: Game, dice: Dice) => {
	const { turn } = projectFor({ game, viewer: "A" })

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

const roll: LastAction = {
	seat: "A",
	kind: "roll",
	auto: false,
	partner: Option.none(),
	resource: Option.none(),
	exchange: Option.none(),
}

const handIn = (game: Game, seat: SeatId) => projectFor({ game, viewer: seat }).own.hand

const called = (viewer: SeatId, seat: SeatId) => (viewer === seat ? "You" : colorName(seat))

describe("what the tiles pay", () => {
	/** What each log says of a roll, and what it must say: every seat the engine paid, with its cards. */
	const rollsIn = (game: Game, dice: Dice) => {
		const after = rolled(game, dice)

		const paid = Array.map(viewers, seat => {
			const [old, now] = [handIn(game, seat), handIn(after, seat)]

			return { seat, cards: cardsOf(resource => now[resource] - old[resource]) }
		})

		const receive = cardsOf(resource =>
			Array.reduce(paid, 0, (sum, { cards }) => sum + cards[resource]),
		)

		return Array.map(viewers, viewer => ({
			said: told({
				before: playing(game, viewer),
				after: playing(after, viewer),
				action: Option.some({ ...roll, exchange: Option.some({ give: noCards, receive }) }),
				absent: [],
			}),
			due: [
				`${called(viewer, "A")} rolled ${dice[0] + dice[1]}`,
				...Array.map(
					Array.filter(paid, ({ cards }) => totalOf(cards) > 0),
					({ seat, cards }) => `${called(viewer, seat)} got ${formatCards(cards)}`,
				),
			],
		}))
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

	const cities = Game.make({
		...rollGame,
		buildings: Array.map(rollGame.buildings, piece => ({ ...piece, kind: "city" as const })),
	})

	for (const [name, game] of [
		["settlements", rollGame],
		["cities", cities],
		[
			"settlements of a hidden bank",
			Game.make({ ...rollGame, rules: { ...rollGame.rules, bankHidden: true } }),
		],
	] as const)
		it(`is told to every seat, card for card, for ${name}`, () => {
			const read = Array.flatMap(everyDice, dice => rollsIn(game, dice))

			for (const { said, due } of read) expect(said).toEqual(due)
			// Some roll pays two seats at once.
			expect(Array.some(read, ({ said }) => said.length > 2)).toBe(true)
		})

	it("is nothing where the bank runs short for two seats", () => {
		const short = Game.make({
			...rollGame,
			seats: Array.map(rollGame.seats, seat => ({
				...seat,
				hand: { ...seat.hand, brick: seat.id === "B" ? 18 : 0 },
			})),
		})

		for (const { said, due } of rollsIn(short, [2, 2])) {
			expect(said).toEqual(due)
			expect(said).toHaveLength(1)
		}
	})

	it("is not guessed over views this tab skipped", () => {
		const before = playing(rollGame, "B")
		const after = playing(rolled(rollGame, [2, 2]), "B")

		expect(told({ before, after, action: Option.none(), absent: [] })).toEqual(["Red rolled 4"])

		// A hand that gained something else besides does not add up either.
		const other = playing(
			Game.make({
				...rollGame,
				seats: Array.map(rollGame.seats, seat => ({
					...seat,
					hand: { ...seat.hand, ore: seat.hand.ore + 1 },
				})),
			}),
			"B",
		)

		expect(told({ before: other, after, action: Option.some(roll), absent: [] })).toEqual([
			"Red rolled 4",
		])
	})
})

describe("names in the log", () => {
	const after = playing(rolled(rollGame, [2, 2]), "A")

	const lines = describeChange({
		before: Option.some(playing(rollGame, "A")),
		after,
		action: Option.some(roll),
		absent: [],
	})

	const heard = (viewer: SeatId) =>
		Array.map(
			lines,
			lineText(
				logNames(viewer)(
					peopleOf({
						code: Option.none(),
						bots: [],
						colors: standardColors,
						profiles: [
							{ seat: "A", name: "Plague", avatar: Option.none(), guest: false },
							{ seat: "C", name: "Bob#1234", avatar: Option.none(), guest: true },
						],
					}),
				),
			),
		)

	it("calls a signed-in player by name in their own log too, and a guest You", () => {
		expect(heard("A")).toEqual(["Plague rolled 4", "Plague got 1 brick", "Bob#1234 got 1 brick"])
		expect(heard("C")).toEqual(["Plague rolled 4", "Plague got 1 brick", "You got 1 brick"])
	})
})
