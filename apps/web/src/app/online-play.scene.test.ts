import { HtmlLocator } from "@effect/ui/html/testing"
import { Locator } from "@effect/ui/testing"
import {
	attemptTurn,
	createSetup,
	DevelopmentCard,
	Game,
	projectFor,
	projectSetup,
	type Game as GameState,
	type SeatId,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Record, Schema, String as Str } from "effect"
import { describe, expect as assert, it } from "vite-plus/test"
import {
	developmentGame,
	limitedRoadGame,
	scarcePlentyGame,
	winningDevelopmentAction,
	winningDevelopmentPurchase,
} from "../../test/development-fixture"
import { completedSetup, purchaseGame } from "../../test/game-fixture"
import { discardGame, offerGame, robberGame, victimGame } from "../../test/online-fixture"
import {
	fakeRoom,
	focusingShown,
	focusOf,
	rollingRoom,
	type FakeRoom,
	type SeatRoom,
	type Table,
} from "../../test/online-room"
import { css, refOf, sceneOf, text, type Tab } from "../../test/scene"
import { victoryGame, winningRoadPurchase } from "../../test/victory-fixture"
import { BoardProjection } from "../canvas/board-renderer"
import { BoardElement } from "../components/board"
import { developmentAttempts } from "../components/development"
import {
	DevelopmentChoice,
	DevelopmentOpener,
	DiscardField,
	MaritimePair,
	OnlineStatus,
	PlacementTarget,
	RollButton,
	TradeClose,
	TradeField,
	TurnStatus,
	VictimButton,
} from "./refs"

const playing = (game: GameState): Table => ({ kind: "playing", game })

const colors = { A: "red", B: "blue", C: "orange", D: "white" } as const

const panel = (seat: SeatId) => `[aria-label="Seat ${seat} (${colors[seat]})"]`

type Hand = Readonly<Record<Resource, number>>

/** A seat's own resource list as its panel reads: each resource name, then its count. */
const handText = (hand: Hand) =>
	Array.join(
		Array.map(Resource.literals, resource => `${resource}${hand[resource]}`),
		"",
	)

const handOf = (game: GameState, seat: SeatId): Hand =>
	// Every queried seat sits in the fixture roster.
	Option.getOrThrow(Array.findFirst(game.seats, candidate => candidate.id === seat)).hand

const cardCount = (hand: Hand) => Array.reduce(Record.values(hand), 0, (sum, cards) => sum + cards)

const costs: Record<"road" | "settlement" | "city", Partial<Hand>> = {
	road: { lumber: 1, brick: 1 },
	settlement: { lumber: 1, brick: 1, wool: 1, grain: 1 },
	city: { grain: 2, ore: 3 },
}

const { role } = HtmlLocator

/**
 * `viewer`'s tab, connected and holding the room's current view, driven by
 * `steps`, which answer its sends through `seat`.
 */
const tab = (room: FakeRoom, viewer: SeatId, steps: (s: Tab, seat: SeatRoom) => Tab) =>
	sceneOf({ model: room.tab(viewer), steps: s => steps(s, room.as(viewer)) })

const isProjection = Schema.is(BoardProjection)

const boardTargets = (s: Tab) => {
	// A missing board element must fail the scene assertion.
	const projection = s.get(Locator.tag("settle-board")).props?.projection

	// The board element must carry a whole projection.
	if (!isProjection(projection)) throw new Error("Expected the board's projection")

	return projection.pieces.targets
}

const noTargets = (s: Tab) => {
	assert(boardTargets(s)).toEqual([])

	return s
}

const turnControls = /^(Roll dice|End turn|Build road|Build settlement|Build city|Exchange cards)$/

describe("online setup", () => {
	it("renders this seat's placement and keeps a renderer failure alert through the room's next view", () => {
		const setup = createSetup({ board: purchaseGame().board, seatCount: 3, generation: 0 })
		const progress = projectSetup(setup).progress

		// The first step of a fresh setup is seat A's settlement.
		if (progress.kind !== "settlement") throw new Error("Expected a settlement")
		const room = fakeRoom({ kind: "placing", setup })

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(role("heading", { name: "Initial placement" }))
				.toExist()
				.expect(text("Settlement target for seat A"))
				.toExist()
				.fireElement(BoardElement, Locator.tag("settle-board"), "render-failed", {
					message: "Dead renderer",
				})
				.change(css("#placement-target"), Array.getUnsafe(progress.legalVertices, 0))
				.click(role("button", { name: "Place settlement" }))
				.pipe(seatRoom.answers(1))
				.expect(
					text(`Seat A placed a settlement at ${Array.getUnsafe(progress.legalVertices, 0)}.`),
				)
				.toExist()
				.expect(role("alert"))
				.toHaveText("Dead renderer"),
		)

		tab(room, "B", s => s.expect(text("Waiting for seat A")).toExist())
	})

	for (const count of [3, 4] as const)
		it(`hands ${count} seats from the final setup road to seat A's roll`, () => {
			const full = completedSetup(count)
			const setup = { ...full, placements: full.placements.slice(0, -1) }
			const progress = projectSetup(setup).progress

			// Abort the test when the fixture does not reach the final road.
			if (progress.kind !== "road" || progress.seat !== "A")
				throw new Error("Expected A's final road")
			const last = full.placements.at(-1)

			// The final placement of a completed setup is a road.
			if (last?.kind !== "road") throw new Error("Expected a road")
			const room = fakeRoom({ kind: "placing", setup })

			tab(room, "A", (s, seatRoom) =>
				s
					.change(css("#placement-target"), last.edge)
					.click(role("button", { name: "Place road" }))
					.pipe(seatRoom.answersFocusing(1, RollButton))
					.expect(text("Initial placement complete."))
					.toExist()
					.expect(role("button", { name: "Roll dice" }))
					.toExist()
					.expect(css("#turn-status"))
					.toHaveText("Seat A. Roll the dice.")
					.expect(css("#placement-target"))
					.toHaveCount(0)
					.expect(css(".supply"))
					.toHaveCount(count),
			)

			for (const seat of Array.take(["A", "B", "C", "D"] as const, count))
				tab(room, seat, s =>
					s
						.expect(css(`${panel(seat)} .supply`))
						.toHaveText("Supply remaining: 3 settlements, 13 roads, 4 cities.")
						.expect(css(".seat-summary dl"))
						.toHaveCount(1)
						.expect(role("button", { name: "Roll dice" }))
						.toHaveCount(seat === "A" ? 1 : 0),
				)
		})
})

describe("online turns", () => {
	it("rolls through the room, gains production, and passes the roll to seat B", () => {
		const game = Schema.decodeSync(Game)({
			...purchaseGame(),
			progress: {
				...purchaseGame().progress,
				turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
			},
		})

		// On a four the fixture board pays seat A and seat C one brick each, and seat B nothing.
		const room = rollingRoom({ table: playing(game), dice: [[2, 2]], watching: [] })
		const brick = (seat: SeatId) => ({ ...handOf(game, seat), brick: handOf(game, seat).brick + 1 })
		const rolled = { A: brick("A"), B: handOf(game, "B"), C: brick("C") }

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Roll dice" }))
				.pipe(seatRoom.answersFocusing(1, MaritimePair))
				.expect(text("Seat A rolled 2 + 2 = 4."))
				.toExist()
				.expect(css(`${panel("A")} dl`))
				.toHaveText(handText(rolled.A))
				.expect(css(`${panel("C")} .hand-count`))
				.toHaveText(`${cardCount(rolled.C)} cards in hand`)
				.expect(css("#turn-status"))
				.toHaveText("Seat A. Build, trade or end turn.")
				.click(role("button", { name: "End turn" }))
				.pipe(seatRoom.answersFocusing(2, TurnStatus))
				.expect(text("Seat A ended turn. Seat B to roll."))
				.toExist(),
		)

		tab(room, "B", s =>
			s
				.expect(role("button", { name: "Roll dice" }))
				.toExist()
				.expect(css(`${panel("B")} dl`))
				.toHaveText(handText(rolled.B)),
		)

		tab(room, "C", s =>
			s
				.expect(css(`${panel("C")} dl`))
				.toHaveText(handText(rolled.C))
				.expect(css(`${panel("A")} .hand-count`))
				.toHaveText(`${cardCount(rolled.A)} cards in hand`),
		)
	})

	it("doubles a city's production for its own seat's hand", () => {
		const source = purchaseGame()

		const game = Schema.decodeSync(Game)({
			...source,
			progress: {
				...source.progress,
				turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
			},
			buildings: Array.map(source.buildings, (piece, index) =>
				index === 0 ? { ...piece, kind: "city" } : piece,
			),
		})

		const room = rollingRoom({ table: playing(game), dice: [[5, 6]], watching: [] })
		const before = handOf(game, "A")

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Roll dice" }))
				.pipe(seatRoom.answers(1))
				.expect(css(`${panel("A")} dl`))
				.toHaveText(handText({ ...before, wool: before.wool + 2 })),
		)
	})

	it("rolls a seven that pauses every action and pays no one", () => {
		const base = purchaseGame()

		const game = Schema.decodeSync(Game)({
			...base,
			progress: {
				...base.progress,
				turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
			},
			seats: Array.map(base.seats, seat =>
				seat.id === "A"
					? { ...seat, hand: { lumber: 1, wool: 1, grain: 1, brick: 1, ore: 1 } }
					: seat,
			),
		})

		const room = rollingRoom({ table: playing(game), dice: [[3, 4]], watching: [] })

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Roll dice" }))
				.pipe(seatRoom.answersFocusing(1, PlacementTarget))
				.expect(css("#turn-status"))
				.toHaveText("Seat A rolled seven. Move the robber to a different hex.")
				.expect(role("button", { name: turnControls }))
				.toHaveCount(0),
		)

		for (const seat of ["A", "B", "C"] as const)
			tab(room, seat, s =>
				Array.reduce(
					Array.filter(["A", "B", "C"] as const, other => other !== seat),
					s.expect(css(`${panel(seat)} dl`)).toHaveText(handText(handOf(game, seat))),
					(at, other) =>
						at
							.expect(css(`${panel(other)} .hand-count`))
							.toHaveText(`${cardCount(handOf(game, other))} cards in hand`),
				),
			)
	})

	for (const kind of ["road", "settlement", "city"] as const)
		it(`buys a ${kind} at a projected target through the room`, () => {
			const seek = (game: GameState, depth: number): GameState => {
				const view = projectFor({ game, viewer: "A" })

				// An unexpected turn phase invalidates the fixture and must fail the test.
				if (view.turn.kind !== "actions") throw new Error("Expected actions")

				if (Array.some(view.turn.builds, attempt => attempt.target.kind === kind)) return game

				// Abort the test when the fixture does not reach the required state.
				if (depth === 0) throw new Error("No fixture target")

				const result = attemptTurn({
					game,
					// Abort the fixture if its required build is unavailable.
					attempt: Option.getOrThrow(
						Array.findFirst(view.turn.builds, attempt => attempt.target.kind === "road"),
					),
				})

				// A rejected fixture action must abort the test.
				if (result.kind !== "accepted") throw new Error("Fixture road rejected")

				return seek(result.game, depth - 1)
			}

			const game = seek(purchaseGame(), 5)
			const turn = projectFor({ game, viewer: "A" }).turn

			// An unexpected turn phase invalidates the fixture and must fail the test.
			if (turn.kind !== "actions") throw new Error("Expected actions")

			// Abort the fixture if its required build is unavailable.
			const build = Option.getOrThrow(
				Array.findFirst(turn.builds, attempt => attempt.target.kind === kind),
			)

			const target = build.target.kind === "road" ? build.target.edge : build.target.vertex
			const room = fakeRoom(playing(game))
			const before = handOf(game, "A")
			const paid = Record.map(before, (cards, resource) => cards - (costs[kind][resource] ?? 0))

			tab(room, "A", (s, seatRoom) =>
				s
					.change(css("#build-kind"), kind)
					.change(css("#placement-target"), target)
					.click(role("button", { name: `Build ${kind}` }))
					.pipe(seatRoom.answers(1))
					.expect(text(`Seat A placed a ${kind} at ${target}.`))
					.toExist()
					.expect(css(`${panel("A")} .owned-pieces`))
					.toHaveText(new RegExp(target))
					.expect(css(`${panel("A")} dl`))
					.toHaveText(handText(paid)),
			)

			tab(room, "B", s =>
				s
					.expect(css(`${panel("A")} .owned-pieces`))
					.toHaveText(new RegExp(target))
					.expect(css(`${panel("A")} .hand-count`))
					.toHaveText(`${cardCount(paid)} cards in hand`),
			)
		})

	it("shows this seat's own resources and only card counts for the others, before and after its turn", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))

		const count = (seat: SeatId) =>
			Array.reduce(Record.values(handOf(game, seat)), 0, (sum, cards) => sum + cards)

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(css(`${panel("A")} dd`))
				.toHaveCount(5)
				.expect(css(`${panel("B")} .hand-count`))
				.toHaveText(`${count("B")} cards in hand`)
				.expect(css(`${panel("C")} .hand-count`))
				.toHaveText(`${count("C")} cards in hand`)
				.expect(css(`${panel("B")} dd`))
				.toHaveCount(0)
				.click(role("button", { name: "End turn" }))
				.pipe(seatRoom.answers(1))
				.expect(css(`${panel("A")} dd`))
				.toHaveCount(5)
				.expect(css(`${panel("B")} dd`))
				.toHaveCount(0),
		)

		tab(room, "B", s =>
			s
				.expect(css(`${panel("B")} dd`))
				.toHaveCount(5)
				.expect(css(`${panel("A")} .hand-count`))
				.toHaveText(`${count("A")} cards in hand`),
		)
	})

	it("describes the live robber without changing the generated board", () => {
		const initial = purchaseGame()

		// Missing referenced board geometry must fail the test.
		const robber = Option.getOrThrow(
			Array.findFirst(initial.board.hexes, hex => hex.id !== initial.board.robber),
		).id

		const room = fakeRoom(playing(Game.make({ ...initial, robber })))

		for (const viewer of ["A", "B"] as const)
			tab(room, viewer, s =>
				s
					.expect(
						role("img", {
							name: `Generated base board, seed 2025. 19 terrain hexes, 18 number tokens, 9 ports. Robber on hex ${robber}.`,
						}),
					)
					.toExist()
					.expect(text(`Robber on hex ${robber}.`))
					.toExist(),
			)
	})

	it("trades with the bank through the room and ends the turn", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		// Abort the test if the fixture has no required candidate.
		const attempt = Option.getOrThrow(Array.head(turn.maritime))
		const rate = turn.rates[attempt.give]
		const before = handOf(game, "A")
		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s
				.change(css("#maritime-pair"), `${attempt.give}:${attempt.receive}`)
				.expect(text(`Pay ${rate} ${attempt.give}. Receive 1 ${attempt.receive}.`))
				.toExist()
				.click(role("button", { name: "Exchange cards" }))
				.pipe(seatRoom.answers(1))
				.expect(css(`${panel("A")} dl`))
				.toHaveText(
					handText({
						...before,
						[attempt.give]: before[attempt.give] - rate,
						[attempt.receive]: before[attempt.receive] + 1,
					}),
				)
				.expect(role("button", { name: "Exchange cards" }))
				.toHaveCount(0)
				.expect(css("#maritime-pair"))
				.toHaveValue("")
				.click(role("button", { name: "End turn" }))
				.pipe(seatRoom.answers(2))
				.expect(role("button", { name: "End turn" }))
				.toHaveCount(0),
		)
	})

	it("announces the winner to every seat and leaves no controls or board targets", () => {
		const room = fakeRoom(playing(victoryGame()))

		for (const viewer of ["A", "B", "C"] as const)
			tab(room, viewer, s =>
				s
					.expect(css("#turn-status"))
					.toHaveText("Seat A wins with 10 points, including 0 hidden victory points. Game over.")
					.expect(role("button", { name: turnControls }))
					.toHaveCount(0)
					.expect(role("button", { name: /^Propose as seat/ }))
					.toHaveCount(0)
					.pipe(noTargets),
			)
	})

	it("wins on a road bought through the room, focusing the announcement", () => {
		const { game, attempt } = winningRoadPurchase()

		// Abort the test when the fixture does not reach the required state.
		if (attempt.target.kind !== "road") throw new Error("Expected a road")
		const { edge } = attempt.target
		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s
				.change(css("#placement-target"), edge)
				.click(role("button", { name: "Build road" }))
				.pipe(seatRoom.answersFocusing(1, TurnStatus))
				.expect(text("Seat A wins with 10 points."))
				.toExist()
				.expect(css("#turn-status"))
				.toHaveText("Seat A wins with 10 points, including 0 hidden victory points. Game over.")
				.expect(css("#placement-target"))
				.toHaveCount(0)
				.expect(css("#build-kind"))
				.toHaveCount(0)
				.expect(css("#maritime-pair"))
				.toHaveCount(0)
				.expect(role("button", { name: turnControls }))
				.toHaveCount(0)
				.pipe(noTargets),
		)
	})
})

describe("online seven", () => {
	it("takes each discard in its own seat's tab, the later roster seat first, then hands the robber to the roller", () => {
		const room = fakeRoom(playing(discardGame()))

		tab(room, "B", s =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Seat A rolled seven. Seats B and C must discard.")
				.expect(css("#discard-brick"))
				.toExist(),
		)

		tab(room, "C", (s, seatRoom) =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Seat A rolled seven. Seats B and C must discard.")
				.type(css("#discard-lumber"), "2")
				.type(css("#discard-wool"), "2")
				.type(css("#discard-grain"), "0")
				.type(css("#discard-brick"), "0")
				.type(css("#discard-ore"), "0")
				.click(role("button", { name: "Discard cards" }))
				.pipe(seatRoom.answersFocusing(1, TurnStatus))
				.expect(text("Seat C discarded 4 cards."))
				.toExist()
				.expect(css("#turn-status"))
				.toHaveText("Seat A rolled seven. Seat B must discard.")
				.expect(css("#discard-brick"))
				.toHaveCount(0),
		)

		tab(room, "B", (s, seatRoom) =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Seat A rolled seven. Seat B must discard.")
				.type(css("#discard-lumber"), "2")
				.type(css("#discard-wool"), "2")
				.type(css("#discard-grain"), "1")
				.type(css("#discard-brick"), "0")
				.type(css("#discard-ore"), "0")
				.click(role("button", { name: "Discard cards" }))
				.pipe(seatRoom.answersFocusing(1, TurnStatus))
				.expect(text("Seat B discarded 5 cards."))
				.toExist()
				.expect(css("#discard-brick"))
				.toHaveCount(0)
				.expect(css(`${panel("B")} dl`))
				.toHaveText(handText({ lumber: 0, wool: 0, grain: 1, brick: 2, ore: 2 })),
		)

		tab(room, "A", s =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Seat A rolled seven. Move the robber to a different hex.")
				.expect(text("Robber hex target"))
				.toExist(),
		)
	})

	it("moves the robber and steals one card, naming no resource, then resumes the roller's actions", () => {
		const robber = robberGame()

		const target = Option.getOrThrow(
			Array.findFirst(victimGame().board.hexes, hex => hex.id === victimGame().robber),
		).id

		const room = fakeRoom(playing(robber))

		tab(room, "A", (s, seatRoom) =>
			s
				.change(css("#placement-target"), target)
				.click(role("button", { name: "Move robber to hex" }))
				.pipe(seatRoom.answersFocusing(1, VictimButton.at(0)))
				.expect(text(`The robber moved to ${target}.`))
				.toExist()
				.click(role("button", { name: /^Steal from seat B/ }))
				.pipe(seatRoom.answersFocusing(2, MaritimePair))
				.expect(text("Seat A stole 1 card from seat B."))
				.toExist()
				.expect(role("button", { name: "End turn" }))
				.toExist()
				.expect(role("button", { name: "Roll dice" }))
				.toHaveCount(0),
		)
	})
})

describe("online negotiation", () => {
	it("proposes to the active seat, counters with reversed roles, and accepts in the responder's tab", () => {
		const base = purchaseGame()

		const game = Game.make({
			...base,
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 },
			})),
		})

		const room = fakeRoom(playing(game))

		tab(room, "B", (s, seatRoom) =>
			s
				.click(role("button", { name: "Propose as seat B to seat A" }))
				.pipe(focusingShown(TradeField.at("give-lumber")))
				.type(css("#trade-give-brick"), "1")
				.type(css("#trade-receive-ore"), "1")
				.click(role("button", { name: "Send offer" }))
				.pipe(seatRoom.answers(1))
				.expect(text("Seat B offered seat A give 1 brick; request 1 ore."))
				.toExist()
				.expect(css("#trade-give-brick"))
				.toHaveCount(0),
		)

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(role("button", { name: "End turn" }))
				.toHaveCount(0)
				.click(role("button", { name: "Counter as seat A" }))
				.pipe(focusingShown(TradeField.at("give-lumber")))
				.type(css("#trade-give-ore"), "2")
				.type(css("#trade-receive-brick"), "1")
				.click(role("button", { name: "Send counteroffer" }))
				.pipe(seatRoom.answers(1))
				.expect(role("button", { name: "Accept as seat A" }))
				.toHaveCount(0),
		)

		tab(room, "C", s => s.expect(css(".trade-controls button")).toHaveCount(0))

		tab(room, "B", (s, seatRoom) =>
			s
				.click(role("button", { name: "Accept as seat B" }))
				.pipe(seatRoom.answers(1))
				.expect(
					text(
						"Seat B accepted seat A to seat B: give 2 ore; request 1 brick. Both payments transferred. Bank unchanged.",
					),
				)
				.toExist()
				.expect(css(`${panel("B")} dl`))
				.toHaveText(handText({ lumber: 3, wool: 3, grain: 3, brick: 2, ore: 5 })),
		)

		tab(room, "A", s =>
			s
				.expect(role("button", { name: "End turn" }))
				.toExist()
				.expect(css("#maritime-pair"))
				.toExist()
				.expect(css(`${panel("A")} dl`))
				.toHaveText(handText({ lumber: 3, wool: 3, grain: 3, brick: 4, ore: 1 })),
		)
	})

	for (const [closer, label] of [
		["B", "Decline as seat B"],
		["A", "Cancel as seat A"],
	] as const)
		it(`explains an unaffordable request and lets ${closer === "B" ? "the responder decline" : "the proposer cancel"}`, () => {
			const game = purchaseGame()
			const room = fakeRoom(playing(game))

			tab(room, "A", (s, seatRoom) =>
				s
					.click(role("button", { name: "Propose as seat A to seat B" }))
					.pipe(focusingShown(TradeField.at("give-lumber")))
					.type(css("#trade-give-brick"), "1")
					.type(css("#trade-receive-ore"), "19")
					.click(role("button", { name: "Send offer" }))
					.pipe(seatRoom.answers(1)),
			)

			tab(room, "B", s =>
				s
					.expect(text(/cannot afford the requested cards/))
					.toExist()
					.expect(role("button", { name: "Accept as seat B" }))
					.toHaveCount(0),
			)

			tab(room, closer, (s, seatRoom) =>
				s.click(role("button", { name: label })).pipe(seatRoom.answers(1)),
			)

			tab(room, "A", s =>
				s
					.expect(role("button", { name: "End turn" }))
					.toExist()
					.expect(css(`${panel("A")} dl`))
					.toHaveText(handText(handOf(game, "A"))),
			)
		})
})

/** A tab whose seat holds no development card names one only in its own empty rows, log included. */
const namesNoCard = (s: Tab) => {
	assert(
		Array.reduce(DevelopmentCard.literals, Locator.textOf(s.root), (page, kind) =>
			Str.replace(`${kind}: 0 ready; 0 bought this turn`, "")(page),
		),
	).not.toMatch(/knight|road-building|year-of-plenty|monopoly|victory-point/)

	return s
}

describe("online development cards", () => {
	it("lists a bought card in its buyer's tab without a click and off turn, and only the deck count elsewhere", () => {
		const game = purchaseGame()
		const room = rollingRoom({ table: playing(game), dice: [[2, 2]], watching: everySeat })
		const deck = new RegExp(`^Development deck: ${projectFor({ game, viewer: "B" }).deck - 1}\\.`)

		/** The tab `seat` has watched since before the purchase, its log included. */
		const watching = (seat: SeatId, steps: (s: Tab) => Tab) =>
			sceneOf({ model: room.watched(seat).model, steps })

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Buy development card" }))
				.pipe(seatRoom.answers(1))
				.expect(text("knight: 0 ready; 1 bought this turn"))
				.toExist()
				.expect(role("button", { name: "Play knight" }))
				.toBeAbsent(),
		)

		for (const seat of ["B", "C"] as const)
			watching(seat, s =>
				s
					.pipe(namesNoCard)
					.expect(gameLog)
					.toHaveText("Seat A bought a development card.")
					.expect(text(deck))
					.toExist(),
			)

		tab(room, "A", (s, seatRoom) =>
			s.click(role("button", { name: "End turn" })).pipe(seatRoom.answersFocusing(1, TurnStatus)),
		)

		tab(room, "B", (s, seatRoom) =>
			s.click(role("button", { name: "Roll dice" })).pipe(seatRoom.answers(1)),
		)

		watching("A", s =>
			s
				.expect(text("Dice 2 + 2 = 4"))
				.toExist()
				.expect(text("knight: 1 ready; 0 bought this turn"))
				.toExist()
				.expect(role("button", { name: "Play knight" }))
				.toBeAbsent(),
		)

		for (const seat of ["B", "C"] as const) watching(seat, s => s.pipe(namesNoCard))
	})

	for (const beforeRoll of [true, false])
		it(`plays a Knight ${beforeRoll ? "before" : "after"} rolling and resumes without changing the dice`, () => {
			const game = developmentGame({ card: "knight", beforeRoll })

			const committed = attemptTurn({
				game,
				// Abort the fixture if its required playable card is unavailable.
				attempt: Option.getOrThrow(
					Array.head(developmentAttempts(projectFor({ game, viewer: "A" })).plays),
				),
			})

			// A rejected fixture action must abort the test.
			if (committed.kind !== "accepted") throw new Error("Expected Knight")
			const robber = projectFor({ game: committed.game, viewer: "A" }).turn

			// Abort the test when the fixture does not reach the required state.
			if (robber.kind !== "moving-robber") throw new Error("Expected robber")

			// Abort the fixture if no robber move skips straight back to the turn.
			const move = Option.getOrThrow(
				Array.findFirst(robber.moves, attempt => {
					const result = attemptTurn({ game: committed.game, attempt })

					return (
						result.kind === "accepted" &&
						result.game.progress.kind === "running" &&
						result.game.progress.activity.kind === "ready"
					)
				}),
			)

			const room = fakeRoom(playing(game))

			tab(room, "A", (s, seatRoom) =>
				s
					.click(role("button", { name: "Play knight" }))
					.pipe(seatRoom.answersFocusing(1, PlacementTarget))
					.expect(css("#turn-status"))
					.toHaveText("Seat A played a Knight. Move the robber to a different hex.")
					.expect(role("button", { name: /^(Roll dice|End turn)$/ }))
					.toHaveCount(0)
					.change(css("#placement-target"), move.target.hex)
					.click(role("button", { name: "Move robber to hex" }))
					.pipe(seatRoom.answersFocusing(2, beforeRoll ? RollButton : MaritimePair))
					.expect(role("button", { name: beforeRoll ? "Roll dice" : "End turn" }))
					.toExist()
					.pipe(rolled =>
						beforeRoll
							? rolled.expect(text(/Dice /)).toBeAbsent()
							: rolled.expect(text("Dice 1 + 1 = 2")).toExist(),
					),
			)
		})

	for (const card of ["year-of-plenty", "monopoly"] as const)
		it(`opens, cancels and plays a ${card} choice through the room`, () => {
			const game = developmentGame({ card, beforeRoll: false })

			// Abort the test if its fixture card cannot be played.
			const attempt = Option.getOrThrow(
				Array.findFirst(
					developmentAttempts(projectFor({ game, viewer: "A" })).plays,
					play => play.kind === `play-${card}`,
				),
			)

			const choice = attempt.kind === "play-monopoly" ? attempt.resource : "2 brick"
			const room = fakeRoom(playing(game))

			tab(room, "A", (s, seatRoom) =>
				s
					.click(role("button", { name: `Choose ${card}` }))
					.pipe(focusingShown(DevelopmentChoice))
					.click(role("button", { name: "Cancel card choice" }))
					.pipe(focusingShown(DevelopmentOpener.at(`play-${card}`)))
					.click(role("button", { name: `Choose ${card}` }))
					.pipe(focusingShown(DevelopmentChoice))
					.change(css("#development-choice"), choice)
					.click(role("button", { name: "Play selected card" }))
					.pipe(seatRoom.answers(1))
					.expect(text(`${card}: 0 ready; 0 bought this turn`))
					.toExist(),
			)
		})

	it("requires both free roads, places the second the room projects, and returns to the roll", () => {
		const game = developmentGame({ card: "road-building", beforeRoll: true })

		const committed = attemptTurn({
			game,
			// Abort the test if its fixture card cannot be played.
			attempt: Option.getOrThrow(
				Array.findFirst(
					developmentAttempts(projectFor({ game, viewer: "A" })).plays,
					play => play.kind === "play-road-building",
				),
			),
		})

		// A rejected fixture action must abort the test.
		if (committed.kind !== "accepted") throw new Error("Expected card commitment")
		const first = projectFor({ game: committed.game, viewer: "A" }).turn

		// Abort the test when the fixture does not reach the required state.
		if (first.kind !== "free-roads") throw new Error("Expected first road")
		const placed = attemptTurn({ game: committed.game, attempt: Array.getUnsafe(first.roads, 0) })

		// A rejected fixture action must abort the test.
		if (placed.kind !== "accepted") throw new Error("Expected first placement")
		const second = projectFor({ game: placed.game, viewer: "A" }).turn

		// Abort the test when the fixture does not reach the required state.
		if (second.kind !== "free-roads") throw new Error("Expected second road")
		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Play road-building" }))
				.pipe(seatRoom.answersFocusing(1, PlacementTarget))
				.expect(role("combobox", { name: "Free road target" }))
				.toExist()
				.expect(role("button", { name: /^(Roll dice|End turn)$/ }))
				.toHaveCount(0)
				.change(css("#placement-target"), Array.getUnsafe(first.roads, 0).edge)
				.click(role("button", { name: "Place free road" }))
				.pipe(seatRoom.answersFocusing(2, PlacementTarget))
				.expect(role("combobox", { name: "Free road target" }))
				.toExist()
				.change(css("#placement-target"), Array.getUnsafe(second.roads, 0).edge)
				.click(role("button", { name: "Place free road" }))
				.pipe(seatRoom.answersFocusing(3, RollButton))
				.expect(role("button", { name: "Roll dice" }))
				.toExist()
				.expect(role("combobox", { name: "Free road target" }))
				.toBeAbsent(),
		)
	})

	it("ends free roads by itself when the last road is placed, and offers no play with none left", () => {
		const game = limitedRoadGame(14)

		const committed = attemptTurn({
			game,
			// Abort the fixture if its required playable card is unavailable.
			attempt: Option.getOrThrow(
				Array.head(developmentAttempts(projectFor({ game, viewer: "A" })).plays),
			),
		})

		// A rejected fixture action must abort the test.
		if (committed.kind !== "accepted") throw new Error("Expected free roads")
		const free = projectFor({ game: committed.game, viewer: "A" }).turn

		// Abort the test when the fixture does not reach the required state.
		if (free.kind !== "free-roads") throw new Error("Expected free road")

		tab(fakeRoom(playing(game)), "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Play road-building" }))
				.pipe(seatRoom.answers(1))
				.change(css("#placement-target"), Array.getUnsafe(free.roads, 0).edge)
				.click(role("button", { name: "Place free road" }))
				.pipe(seatRoom.answersFocusing(2, MaritimePair))
				.expect(role("button", { name: "End turn" }))
				.toExist()
				.expect(role("combobox", { name: "Free road target" }))
				.toBeAbsent(),
		)

		tab(fakeRoom(playing(limitedRoadGame(15))), "A", s =>
			s.expect(role("button", { name: "Play road-building" })).toBeAbsent(),
		)
	})

	it("offers year-of-plenty only the cards the bank holds, and no play from an empty bank", () => {
		tab(fakeRoom(playing(scarcePlentyGame(1))), "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Choose year-of-plenty" }))
				.pipe(focusingShown(DevelopmentChoice))
				.expect(role("option", { name: "1 ore" }))
				.toExist()
				.click(role("button", { name: "Play selected card" }))
				.pipe(seatRoom.answers(1))
				.expect(css(`${panel("A")} dl`))
				.toHaveText(handText({ lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 }))
				.expect(role("button", { name: "Choose year-of-plenty" }))
				.toBeAbsent(),
		)

		tab(fakeRoom(playing(scarcePlentyGame(0))), "A", s =>
			s
				.expect(text("year-of-plenty: 1 ready; 0 bought this turn"))
				.toExist()
				.expect(role("button", { name: "Choose year-of-plenty" }))
				.toBeAbsent(),
		)
	})

	it("wins on a bought hidden point and announces the exact totals to every seat", () => {
		const room = fakeRoom(playing(winningDevelopmentPurchase()))

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Buy development card" }))
				.pipe(seatRoom.answersFocusing(1, TurnStatus))
				.expect(css("#turn-status"))
				.toHaveText("Seat A wins with 10 points, including 2 hidden victory points. Game over.")
				.expect(role("button", { name: "Buy development card" }))
				.toBeAbsent()
				.expect(role("button", { name: "End turn" }))
				.toBeAbsent(),
		)

		tab(room, "B", s =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Seat A wins with 10 points, including 2 hidden victory points. Game over."),
		)
	})

	for (const card of ["knight", "road-building"] as const)
		it(`stops a winning ${card} before any further step`, () => {
			const { attempt } = winningRoadPurchase()

			// Abort the test when the fixture does not reach the required state.
			if (attempt.target.kind !== "road") throw new Error("Expected a road")
			const { edge } = attempt.target

			tab(fakeRoom(playing(winningDevelopmentAction(card))), "A", (s, seatRoom) =>
				(card === "road-building"
					? s
							.click(role("button", { name: `Play ${card}` }))
							.pipe(seatRoom.answersFocusing(1, PlacementTarget))
							.change(css("#placement-target"), edge)
							.click(role("button", { name: "Place free road" }))
							.pipe(seatRoom.answersFocusing(2, TurnStatus))
					: s
							.click(role("button", { name: `Play ${card}` }))
							.pipe(seatRoom.answersFocusing(1, TurnStatus))
				)
					.expect(css("#turn-status"))
					.toHaveText("Seat A wins with 10 points, including 0 hidden victory points. Game over.")
					.expect(role("combobox", { name: "Free road target" }))
					.toBeAbsent()
					.expect(role("combobox", { name: "Robber hex target" }))
					.toBeAbsent()
					.expect(role("button", { name: "Roll dice" }))
					.toBeAbsent()
					.pipe(noTargets),
			)
		})
})

const gameLog = css('[aria-label="Game log"]')

/** Each watched seat's tab shows exactly `lines(seat)` in its game log. */
const logsRead = (
	room: FakeRoom,
	seats: ReadonlyArray<SeatId>,
	lines: (seat: SeatId) => ReadonlyArray<string>,
) => {
	for (const seat of seats)
		sceneOf({
			model: room.watched(seat).model,
			steps: s => s.expect(gameLog).toHaveText(Array.join(lines(seat), "")),
		})
}

/** The ref keys the room's pushed views focused in a watched seat's tab, in order. Nothing else may be issued. */
const pushedFocus = (room: FakeRoom, seat: SeatId) =>
	Array.map(room.watched(seat).commands, command => Option.getOrThrow(focusOf(command)))

const everySeat = ["A", "B", "C"] as const

/** A's turn after rolling, with three of every resource in each seat's hand. */
const stockedGame = () => {
	const base = purchaseGame()

	return Game.make({
		...base,
		seats: Array.map(base.seats, seat => ({
			...seat,
			hand: { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 },
		})),
	})
}

describe("online focus on views the room pushes", () => {
	// No answered action lands on these, so the steps above never require them to be shown.
	it("shows the discard field, the decline button and the status banner that focus can land on", () => {
		tab(fakeRoom(playing(discardGame())), "C", s =>
			s
				.expect(refOf(DiscardField.at("brick")))
				.toExist()
				.expect(refOf(OnlineStatus))
				.toExist(),
		)

		tab(fakeRoom(playing(offerGame())), "B", s =>
			s.expect(refOf(TradeClose.at("recipient"))).toExist(),
		)
	})

	it("leaves a seat that already owes a discard alone, then focuses the roller's robber", () => {
		const room = rollingRoom({ table: playing(discardGame()), dice: [], watching: everySeat })

		tab(room, "C", (s, seatRoom) =>
			s
				.type(css("#discard-lumber"), "2")
				.type(css("#discard-wool"), "2")
				.click(role("button", { name: "Discard cards" }))
				.pipe(seatRoom.answers(1)),
		)

		// Seat B already held its own discard, so seat C's discard moves nobody's focus.
		assert(pushedFocus(room, "B")).toEqual([])
		assert(pushedFocus(room, "A")).toEqual([])

		tab(room, "B", (s, seatRoom) =>
			s
				.type(css("#discard-lumber"), "2")
				.type(css("#discard-wool"), "2")
				.type(css("#discard-grain"), "1")
				.click(role("button", { name: "Discard cards" }))
				.pipe(seatRoom.answers(1)),
		)

		assert(pushedFocus(room, "A")).toEqual([PlacementTarget.key])
		assert(pushedFocus(room, "B")).toEqual([])
		assert(pushedFocus(room, "C")).toEqual([])
		logsRead(room, everySeat, () => ["Seat C discarded 4 cards.", "Seat B discarded 5 cards."])
	})

	it("focuses an offer's recipient, not the active seat that could already act or a third seat", () => {
		const room = rollingRoom({ table: playing(stockedGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Propose as seat A to seat B" }))
				.pipe(focusingShown(TradeField.at("give-lumber")))
				.type(css("#trade-give-brick"), "1")
				.type(css("#trade-receive-ore"), "19")
				.click(role("button", { name: "Send offer" }))
				.pipe(seatRoom.answers(1)),
		)

		assert(pushedFocus(room, "B")).toEqual([TradeClose.at("recipient").key])
		assert(pushedFocus(room, "C")).toEqual([])

		tab(room, "B", (s, seatRoom) =>
			s.click(role("button", { name: "Decline as seat B" })).pipe(seatRoom.answers(1)),
		)

		assert(pushedFocus(room, "A")).toEqual([MaritimePair.key])
		assert(pushedFocus(room, "C")).toEqual([])

		tab(room, "C", (s, seatRoom) =>
			s
				.click(role("button", { name: "Propose as seat C to seat A" }))
				.pipe(focusingShown(TradeField.at("give-lumber")))
				.type(css("#trade-give-brick"), "1")
				.type(css("#trade-receive-ore"), "1")
				.click(role("button", { name: "Send offer" }))
				.pipe(seatRoom.answers(1)),
		)

		assert(pushedFocus(room, "A")).toEqual([MaritimePair.key])
		assert(pushedFocus(room, "B")).toEqual([TradeClose.at("recipient").key])
	})
})

describe("online log in every tab", () => {
	it("logs a bank exchange with its counts in every tab", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		// Abort the test if the fixture has no required candidate.
		const attempt = Option.getOrThrow(Array.head(turn.maritime))
		const room = rollingRoom({ table: playing(game), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s
				.change(css("#maritime-pair"), `${attempt.give}:${attempt.receive}`)
				.click(role("button", { name: "Exchange cards" }))
				.pipe(seatRoom.answers(1)),
		)

		logsRead(room, everySeat, () => [
			`Seat A traded ${turn.rates[attempt.give]} ${attempt.give} for 1 ${attempt.receive}.`,
		])
	})

	it("logs a purchase in every tab without naming the card", () => {
		const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s.click(role("button", { name: "Buy development card" })).pipe(seatRoom.answers(1)),
		)

		logsRead(room, everySeat, () => ["Seat A bought a development card."])
	})

	for (const card of ["knight", "road-building"] as const)
		it(`names a played ${card} in every tab`, () => {
			const room = rollingRoom({
				table: playing(developmentGame({ card, beforeRoll: false })),
				dice: [],
				watching: everySeat,
			})

			tab(room, "A", (s, seatRoom) =>
				s.click(role("button", { name: `Play ${card}` })).pipe(seatRoom.answers(1)),
			)

			logsRead(room, everySeat, () => [`Seat A played ${card}.`])
		})

	for (const card of ["year-of-plenty", "monopoly"] as const)
		it(`names a played ${card} in every tab, and no resource`, () => {
			const game = developmentGame({ card, beforeRoll: false })

			// Abort the test if its fixture card cannot be played.
			const attempt = Option.getOrThrow(
				Array.findFirst(
					developmentAttempts(projectFor({ game, viewer: "A" })).plays,
					play => play.kind === `play-${card}`,
				),
			)

			const room = rollingRoom({ table: playing(game), dice: [], watching: everySeat })

			tab(room, "A", (s, seatRoom) =>
				s
					.click(role("button", { name: `Choose ${card}` }))
					.pipe(focusingShown(DevelopmentChoice))
					.change(
						css("#development-choice"),
						attempt.kind === "play-monopoly" ? attempt.resource : "2 brick",
					)
					.click(role("button", { name: "Play selected card" }))
					.pipe(seatRoom.answers(1)),
			)

			logsRead(room, everySeat, () => [`Seat A played ${card}.`])
		})

	for (const [closer, label, outcome] of [
		["B", "Decline as seat B", "declined"],
		["A", "Cancel as seat A", "cancelled"],
	] as const)
		it(`logs a ${outcome} offer by who closed it in every tab`, () => {
			const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

			tab(room, "A", (s, seatRoom) =>
				s
					.click(role("button", { name: "Propose as seat A to seat B" }))
					.pipe(focusingShown(TradeField.at("give-lumber")))
					.type(css("#trade-give-brick"), "1")
					.type(css("#trade-receive-ore"), "19")
					.click(role("button", { name: "Send offer" }))
					.pipe(seatRoom.answers(1)),
			)

			tab(room, closer, (s, seatRoom) =>
				s.click(role("button", { name: label })).pipe(seatRoom.answers(1)),
			)

			logsRead(room, everySeat, () => [
				"Seat A offered seat B give 1 brick; request 19 ore.",
				`Seat ${closer} closed seat A to seat B: give 1 brick; request 19 ore. No cards moved.`,
			])
		})

	it("logs an accepted offer, distinct from a closed one, in every tab", () => {
		const room = rollingRoom({ table: playing(stockedGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s
				.click(role("button", { name: "Propose as seat A to seat B" }))
				.pipe(focusingShown(TradeField.at("give-lumber")))
				.type(css("#trade-give-brick"), "1")
				.type(css("#trade-receive-ore"), "1")
				.click(role("button", { name: "Send offer" }))
				.pipe(seatRoom.answers(1)),
		)

		tab(room, "B", (s, seatRoom) =>
			s.click(role("button", { name: "Accept as seat B" })).pipe(seatRoom.answers(1)),
		)

		logsRead(room, everySeat, () => [
			"Seat A offered seat B give 1 brick; request 1 ore.",
			"Seat B accepted seat A to seat B: give 1 brick; request 1 ore. Both payments transferred. Bank unchanged.",
		])
	})
})
