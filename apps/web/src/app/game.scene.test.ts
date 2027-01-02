import {
	attemptTurn,
	createSetup,
	Game,
	type PlayerView,
	projectFor,
	projectSetup,
	type Game as GameState,
	type SeatId,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Number as Num, Option, Record, Schema, String as Str } from "effect"
import { Component } from "effect/ui"
import { HtmlLocator } from "effect/ui/html/testing"
import { Dialog } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { describe, expect as assert, it } from "vite-plus/test"
import {
	fakeRoom,
	focusing,
	focusOf,
	rollingRoom,
	type FakeRoom,
	type SeatRoom,
	type Table,
} from "../../test/fakes/fake-room"
import {
	developmentGame,
	limitedRoadGame,
	scarcePlentyGame,
	winningDevelopmentAction,
	winningDevelopmentPurchase,
} from "../../test/fixtures/development-fixture"
import { completedSetup, purchaseGame } from "../../test/fixtures/game-fixture"
import {
	colorName,
	discardGame,
	offerGame,
	robberGame,
	rollGame,
	victimGame,
} from "../../test/fixtures/room-fixture"
import { victoryGame, winningRoadPurchase } from "../../test/fixtures/victory-fixture"
import {
	css,
	flyingCards,
	landCards,
	refOf,
	sceneOf,
	text,
	type Tab,
} from "../../test/harness/scene"
import { PlaySounds, StopSound } from "../audio/player"
import { CardChoice, CardChoiceEvents } from "../components/hand/card-choice"
import { DiscardDraft, DiscardDraftEvents } from "../components/hand/discard-draft"
import { FlyCard } from "../components/table/flights"
import { TradeDraft, TradeDraftEvents } from "../components/trade/trade-draft"
import { cardsOf } from "../lib/cards"
import { formatCards } from "../lib/wording"
import { type Flight } from "./events/flights"
import { ShowNews } from "./events/news"
import { Message } from "./message"
import {
	ActionPanel,
	BoardTargets,
	DiscardHand,
	PieceButton,
	StatusBanner,
	RollButton,
	TradeAnswer,
	TradeClose,
	TurnStatus,
	VictimButton,
} from "./refs"
import { SendFrame } from "./root"

const playing = (game: GameState): Table => ({ kind: "playing", game })

/** A seat's card. */
const panel = (seat: SeatId) => `[aria-label="${colorName(seat)}"]`

/** The tab's own resource cards. */
const ownHand = css('[data-slot="resources"]')

/** The place on the board a press builds on, or moves the robber to. */
const place = (id: string) => css(`[id="target-${id}"]`)

const places = css('[id^="target-"]')

const playsOf = ({ turn }: PlayerView) =>
	turn.kind === "actions" || turn.kind === "awaiting-roll" ? turn.plays : []

type Hand = Readonly<Record<Resource, number>>

/** A seat's own hand as its tab reads: the cards it holds, by kind. */
const handText = (hand: Hand) =>
	Array.join(
		Array.map(
			Array.filter(Resource.literals, resource => hand[resource] > 0),
			resource => `${hand[resource]} ${resource}`,
		),
		"",
	)

const handOf = (game: GameState, seat: SeatId): Hand =>
	// Every queried seat sits in the fixture roster.
	Option.getOrThrow(Array.findFirst(game.seats, candidate => candidate.id === seat)).hand

const cardCount = (hand: Hand) => Num.sumAll(Record.values(hand))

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

const noCards = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

type Cards = Partial<Record.ReadonlyRecord<Resource, number>>

/** `seat`'s own turn, in the view the room would send it. */
const turnOf = (room: FakeRoom, seat: SeatId) =>
	// Abort the test when the room is not in play.
	room.tab(seat).held.pipe(
		Option.flatMap(({ stage }) =>
			stage.kind === "playing" ? Option.some(stage.view.turn) : Option.none(),
		),
		Option.getOrThrow,
	)

/** The discard draft reports these cards, as `drafts.play.test.ts` shows its controls do. */
const discards = (room: FakeRoom, seat: SeatId, cards: Cards) => (s: Tab) => {
	const turn = turnOf(room, seat)

	// Abort the test when the seat owes no discard.
	if (turn.kind !== "discarding") throw new Error("Expected a discard")
	const { expected } = turn

	return s.childEmit(
		DiscardDraft,
		`${expected.generation}:${expected.revision}:${expected.seat}`,
		DiscardDraftEvents.Submitted({
			attempt: { kind: "discard", expected, cards: { ...noCards, ...cards } },
		}),
	)
}

/** The trade draft reports a table offer from `seat`. */
const proposes = (room: FakeRoom, seat: SeatId, give: Cards, receive: Cards) => (s: Tab) => {
	const turn = turnOf(room, seat)

	// Abort the test when the seat cannot propose or replace an offer.
	const expected = Option.getOrThrow(
		turn.kind === "actions"
			? turn.proposal
			: turn.kind === "offering"
				? turn.replace
				: Option.none(),
	)

	return s.childEmit(
		TradeDraft,
		TradeDraftEvents.Submitted({
			attempt: {
				kind: "propose-trade",
				expected,
				terms: { give: { ...noCards, ...give }, receive: { ...noCards, ...receive } },
			},
		}),
	)
}

/** The trade draft reports a respondent counteroffer from `seat` (in offeror's give/receive orientation). */
const counters = (room: FakeRoom, seat: SeatId, give: Cards, receive: Cards) => (s: Tab) => {
	const turn = turnOf(room, seat)

	// Abort the test when the seat has no offer to counter.
	if (turn.kind !== "responding") throw new Error("Expected an offer")

	return s.childEmit(
		TradeDraft,
		TradeDraftEvents.Submitted({
			attempt: {
				kind: "respond-trade",
				expected: Option.getOrThrow(turn.counter),
				response: {
					kind: "countered",
					terms: { give: { ...noCards, ...give }, receive: { ...noCards, ...receive } },
				},
			},
		}),
	)
}

const noTargets = (s: Tab) => s.expect(places).toHaveCount(0)

/** The board marks no place until the pointer reaches one, and Tab passes them all by. */
const marksHidden = (s: Tab) =>
	s
		.expect(css("#board-targets"))
		.toHaveAttribute("data-marks", "hover")
		.expect(css('#board-targets button[tabindex="0"]'))
		.toHaveCount(0)

const marksShown = (s: Tab) =>
	s
		.expect(css("#board-targets"))
		.toHaveAttribute("data-marks", "shown")
		.expect(css('#board-targets button[tabindex="-1"]'))
		.toHaveCount(0)

/** A later button lies over an earlier one, so a press on a corner must not find a road that meets it there. */
const roadsBelow = (s: Tab) => {
	const names = Array.map(Locator.all(s.root, places), ({ attrs }) => String(attrs?.["aria-label"]))
	const [roads, others] = Array.span(names, Str.startsWith("Road: "))

	assert(roads.length).toBeGreaterThan(0)
	assert(others.length).toBeGreaterThan(0)
	assert(Array.filter(others, Str.startsWith("Road: "))).toEqual([])

	return s
}

const turnControls = /^(Roll the dice|End turn|Trade|Road|Settlement|City|Development card)/

describe("setup", () => {
	it("renders this seat's placement and updates after the room accepts it", () => {
		const setup = createSetup({ board: purchaseGame().board, seatCount: 3, generation: 0 })
		const progress = projectSetup(setup).progress

		// The first step of a fresh setup is seat A's settlement.
		if (progress.kind !== "settlement") throw new Error("Expected a settlement")
		const room = fakeRoom({ kind: "placing", setup })

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(role("heading", { name: "Initial placement" }))
				.toExist()
				.expect(css("#turn-status"))
				.toHaveText("Place a settlement")
				.expect(places)
				.toHaveCount(progress.legalVertices.length)
				.click(place(Array.getUnsafe(progress.legalVertices, 0)))
				.pipe(seatRoom.answers(1))
				.expect(text("You placed a Settlement"))
				.toExist()
				.expect(css("#turn-status"))
				.toHaveText("Place a road next to it"),
		)

		tab(room, "B", s =>
			s.expect(css("#turn-status")).toHaveText("Red is placing a road").pipe(noTargets),
		)
	})

	it("shows a finger's first tap where it would build, and builds on the second", () => {
		const setup = createSetup({ board: purchaseGame().board, seatCount: 3, generation: 0 })
		const { progress } = projectSetup(setup)

		// The first step of a fresh setup is seat A's settlement.
		if (progress.kind !== "settlement") throw new Error("Expected a settlement")
		const wanted = place(Array.getUnsafe(progress.legalVertices, 0))
		const elsewhere = place(Array.getUnsafe(progress.legalVertices, 1))
		const piece = css("#build-here")
		const tap = { pointerType: "touch" }

		tab(fakeRoom({ kind: "placing", setup }), "A", (s, seatRoom) =>
			s
				.fire(elsewhere, "click", tap)
				.expect(piece)
				.toHaveAttribute("aria-label", "Build a settlement here")
				.expect(css("#turn-status"))
				.toHaveText("Place a settlement")
				.click(css('[data-slot="aside"]'))
				.expect(piece)
				.toBeAbsent()
				.fire(wanted, "click", tap)
				.fire(wanted, "click", tap)
				.pipe(seatRoom.answers(1))
				.expect(css("#turn-status"))
				.toHaveText("Place a road next to it")
				.expect(piece)
				.toBeAbsent(),
		)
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
					.click(place(last.edge))
					.pipe(seatRoom.answersFocusing(1, RollButton))
					.expect(text("You placed a Road"))
					.toExist()
					.expect(role("button", { name: "Roll the dice" }))
					.toExist()
					.expect(css("#turn-status"))
					.toHaveText("Your turn: roll the dice")
					.pipe(noTargets)
					.expect(css('[data-slot="seat-summary"]'))
					.toHaveCount(count),
			)

			for (const seat of Array.take(["A", "B", "C", "D"] as const, count))
				tab(room, seat, s =>
					s
						.expect(ownHand)
						.toExist()
						.expect(role("button", { name: "Roll the dice" }))
						.toHaveCount(seat === "A" ? 1 : 0),
				)
		})
})

describe("turns", () => {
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
				.click(role("button", { name: "Roll the dice" }))
				.pipe(seatRoom.answersFocusing(1, ActionPanel))
				.expect(text("You rolled 4"))
				.toExist()
				.expect(text("You got 1 brick"))
				.toExist()
				.expect(role("img", { name: "Last roll: 2 and 2" }))
				.toExist()
				.expect(ownHand)
				.toHaveText(handText(rolled.A))
				.expect(css(`${panel("C")} [data-slot="cards"]`))
				.toHaveText(String(cardCount(rolled.C)))
				.expect(css("#turn-status"))
				.toHaveText("Your turn: build, trade or end your turn")
				.click(role("button", { name: "End turn" }))
				.pipe(seatRoom.answersFocusing(2, TurnStatus))
				.expect(css("#turn-status"))
				.toHaveText("Blue is about to roll"),
		)

		tab(room, "B", s =>
			s
				.expect(role("button", { name: "Roll the dice" }))
				.toExist()
				.expect(ownHand)
				.toHaveText(handText(rolled.B)),
		)

		tab(room, "C", s =>
			s
				.expect(ownHand)
				.toHaveText(handText(rolled.C))
				.expect(css(`${panel("A")} [data-slot="cards"]`))
				.toHaveText(String(cardCount(rolled.A))),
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
				.click(role("button", { name: "Roll the dice" }))
				.pipe(seatRoom.answers(1))
				.expect(ownHand)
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
				.click(role("button", { name: "Roll the dice" }))
				.pipe(seatRoom.answersFocusing(1, BoardTargets))
				.expect(css("#turn-status"))
				.toHaveText("Move the robber")
				.expect(role("button", { name: turnControls }))
				.toHaveCount(0),
		)

		for (const seat of ["A", "B", "C"] as const)
			tab(room, seat, s =>
				Array.reduce(
					Array.filter(["A", "B", "C"] as const, other => other !== seat),
					s.expect(ownHand).toHaveText(handText(handOf(game, seat))),
					(at, other) =>
						at
							.expect(css(`${panel(other)} [data-slot="cards"]`))
							.toHaveText(String(cardCount(handOf(game, other)))),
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
			const before = handOf(game, "A")
			const paid = Record.map(before, (cards, resource) => cards - (costs[kind][resource] ?? 0))

			const choose = (s: Tab) => s.click(css(`#build-${kind}`)).pipe(focusing(BoardTargets))

			// The player may choose the piece first, or press the place at once.
			for (const ready of [choose, marksHidden]) {
				const room = fakeRoom(playing(game))

				tab(room, "A", (s, seatRoom) =>
					s
						.pipe(ready)
						.click(place(target))
						.pipe(seatRoom.answers(1))
						.expect(
							text(kind === "city" ? "You built a City" : `You placed a ${Str.capitalize(kind)}`),
						)
						.toExist()
						.expect(ownHand)
						.toHaveText(handText(paid)),
				)

				tab(room, "B", s =>
					s.expect(css(`${panel("A")} [data-slot="cards"]`)).toHaveText(String(cardCount(paid))),
				)
			}
		})

	it("marks the places of a chosen piece alone, and hides the marks again on a second press, Escape or a newer view", () => {
		const game = stockedGame()
		const { turn } = projectFor({ game, viewer: "A" })

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		const roads = Array.filter(turn.builds, ({ target }) => target.kind === "road")
		const room = fakeRoom(playing(game))
		const road = css("#build-road")

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(places)
				.toHaveCount(turn.builds.length)
				.pipe(marksHidden, roadsBelow)
				.expect(road)
				.toHaveAttribute("aria-pressed", "false")
				.click(road)
				.pipe(focusing(BoardTargets))
				.expect(road)
				.toHaveAttribute("aria-pressed", "true")
				.expect(css("#turn-status"))
				.toHaveText("Choose a place for your road")
				.expect(css('#board-targets button[aria-label^="Road: "]'))
				.toHaveCount(roads.length)
				.expect(places)
				.toHaveCount(roads.length)
				.pipe(marksShown)
				.click(road)
				.pipe(marksHidden)
				.click(road)
				.pipe(focusing(BoardTargets))
				.fireDocument("keydown", { key: "Escape" })
				.pipe(focusing(PieceButton.at("road")), marksHidden)
				.click(road)
				.pipe(focusing(BoardTargets))
				.click(css("#buy-development"))
				.pipe(noTargets, seatRoom.answers(1), marksHidden),
		)
	})

	it("shows a finger the piece at its first tap, and builds at the second, on the place or on the piece", () => {
		const game = stockedGame()
		const { turn } = projectFor({ game, viewer: "A" })

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		const roads = Array.filter(turn.builds, ({ target }) => target.kind === "road")
		const [attempt, other] = [Array.getUnsafe(roads, 0), Array.getUnsafe(roads, 1)]

		// The filter above keeps only roads.
		if (attempt.target.kind !== "road" || other.target.kind !== "road")
			throw new Error("Expected roads")

		const wanted = place(attempt.target.edge)
		const elsewhere = place(other.target.edge)
		const piece = css("#build-here")
		const tap = { pointerType: "touch" }

		for (const second of [wanted, piece])
			tab(fakeRoom(playing(game)), "A", (s, seatRoom) =>
				s
					.fire(elsewhere, "click", tap)
					.expect(piece)
					.toHaveAttribute("aria-label", "Build a road here")
					// A tap beside the places, or Escape, lets go. A tap on another place moves the choice there.
					.click(css('[data-slot="aside"]'))
					.expect(piece)
					.toBeAbsent()
					.fire(elsewhere, "click", tap)
					.fireDocument("keydown", { key: "Escape" })
					.expect(piece)
					.toBeAbsent()
					.fire(elsewhere, "click", tap)
					.fire(wanted, "click", tap)
					.expect(piece)
					.toHaveCount(1)
					.fire(second, "click", tap)
					.expectHas(SendFrame.make({ message: { kind: "submit", id: 1, attempt } }))
					.pipe(seatRoom.answers(1))
					.expect(piece)
					.toBeAbsent(),
			)

		// The places of a chosen piece are marked already, so one tap builds.
		tab(fakeRoom(playing(game)), "A", (s, seatRoom) =>
			s
				.click(css("#build-road"))
				.pipe(focusing(BoardTargets))
				.fire(wanted, "click", tap)
				.expectHas(SendFrame.make({ message: { kind: "submit", id: 1, attempt } }))
				.pipe(seatRoom.answers(1)),
		)
	})

	it("sends exactly the attempt of the place that was pressed", () => {
		const game = stockedGame()
		const { turn } = projectFor({ game, viewer: "A" })

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		const roads = Array.filter(turn.builds, ({ target }) => target.kind === "road")
		const attempt = Array.getUnsafe(roads, 1)

		// The filter above keeps only roads.
		if (attempt.target.kind !== "road") throw new Error("Expected a road")
		const { edge } = attempt.target
		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s
				.click(css("#build-road"))
				.pipe(focusing(BoardTargets))
				.click(place(edge))
				.expectHas(SendFrame.make({ message: { kind: "submit", id: 1, attempt } }))
				.pipe(seatRoom.answers(1)),
		)
	})

	it("shows this seat's own resources and only card counts for the others, before and after its turn", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))

		const count = (seat: SeatId) => Num.sumAll(Record.values(handOf(game, seat)))

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(css(`${panel("B")} [data-slot="cards"]`))
				.toHaveText(String(count("B")))
				.expect(css(`${panel("C")} [data-slot="cards"]`))
				.toHaveText(String(count("C")))
				.expect(ownHand)
				.toHaveText(handText(handOf(game, "A")))
				.click(role("button", { name: "End turn" }))
				.pipe(seatRoom.answers(1))
				.expect(ownHand)
				.toHaveText(handText(handOf(game, "A"))),
		)

		tab(room, "B", s =>
			s.expect(css(`${panel("A")} [data-slot="cards"]`)).toHaveText(String(count("A"))),
		)
	})

	it("names the terrain the robber stands on, and no id, in every tab", () => {
		const initial = purchaseGame()

		// Missing referenced board geometry must fail the test.
		const robber = Option.getOrThrow(
			Array.findFirst(initial.board.hexes, hex => hex.id !== initial.board.robber),
		)

		// Only the desert has no number, and the robber starts there.
		if (robber.face.terrain === "desert") throw new Error("Expected a numbered hex")
		const { terrain, number } = robber.face

		const room = fakeRoom(playing(Game.make({ ...initial, robber: robber.id })))

		for (const viewer of ["A", "B"] as const)
			tab(room, viewer, s =>
				s
					.expect(
						role("img", {
							name: `Board. The robber is on ${terrain} ${number}.`,
						}),
					)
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
		const { give, receive } = attempt.terms
		const before = handOf(game, "A")
		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s
				.childEmit(TradeDraft, TradeDraftEvents.Submitted({ attempt }))
				.pipe(seatRoom.answers(1))
				.expect(ownHand)
				.toHaveText(
					handText(cardsOf(resource => before[resource] - give[resource] + receive[resource])),
				)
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
					.toHaveText(`${named(viewer, "A")} won with 10 points`)
					.expect(role("button", { name: turnControls }))
					.toHaveCount(0)
					.expect(role("button", { name: /^Offer to/ }))
					.toHaveCount(0)
					.pipe(noTargets),
			)
	})

	it("lists a loser's own hidden points in its score, and only there", () => {
		const game = victoryGame()

		// An unfinished game invalidates the fixture and must fail the test.
		if (game.progress.kind !== "finished") throw new Error("Expected a finished game")

		const deck = game.progress.remaining

		const held = Game.make({
			...game,
			progress: {
				...game.progress,
				// The fixture's deck still holds all its cards.
				remaining: Array.remove(
					deck,
					Option.getOrThrow(Array.findFirstIndex(deck, card => card === "victory-point")),
				),
			},
			seats: Array.map(game.seats, seat =>
				seat.id === "B"
					? { ...seat, development: { ready: ["victory-point"], new: [], played: [] } }
					: seat,
			),
		})

		const known = Option.getOrThrow(
			Array.findFirst(projectFor({ game: held, viewer: "A" }).seats, ({ id }) => id === "B"),
		).points

		const room = fakeRoom(playing(held))

		for (const [viewer, points] of [
			["A", known],
			["B", known + 1],
		] as const)
			tab(room, viewer, s =>
				s
					.expect(css('#seat-B [data-slot="points"]'))
					.toHaveText(`${points} points`)
					.expect(css('[data-slot="score"]'))
					.toHaveText(new RegExp(`^(Red|You) 10 points.*(Blue|You) ${points} points`)),
			)
	})

	it("puts the final score aside to show the board, and brings it back", () => {
		tab(fakeRoom(playing(victoryGame())), "A", s =>
			s
				.expect(css("#play-again"))
				.toExist()
				.childEmit(Dialog, "score", { _tag: "RequestedClose", reason: "close-press" })
				.expect(css("#play-again"))
				.toBeAbsent()
				.expect(css("#turn-status"))
				.toHaveText("You won with 10 points")
				.click(css("#final-score"))
				.expect(css("#play-again"))
				.toExist(),
		)
	})

	it("lets only the host play again, and tells the others that they will come along", () => {
		const room = fakeRoom(playing(victoryGame()))

		tab(room, "A", s => s.expect(css("#next-game")).toBeAbsent())
		tab(room, "B", s =>
			s
				.expect(css("#play-again"))
				.toBeAbsent()
				.expect(css("#next-game"))
				.toHaveText("The host can start another game. You will join it automatically."),
		)
	})

	it("offers every seat the way home from the final score", () => {
		const room = fakeRoom(playing(victoryGame()))

		for (const seat of ["A", "B"] as const)
			tab(room, seat, s => s.expect(css("#go-home")).toHaveAttribute("href", "/"))
	})

	it("shows both races at every seat, and the awards still to win by the bank", () => {
		tab(fakeRoom(playing(purchaseGame())), "A", s =>
			s
				.expect(css('[data-slot="seat-summary"] [data-slot="road-length"]'))
				.toHaveCount(3)
				.expect(css('[data-slot="seat-summary"] [data-slot="knights"]'))
				.toHaveCount(3)
				.expect(css('[data-award="won"]'))
				.toHaveCount(0)
				.expect(css('[data-slot="open-award"]'))
				.toHaveCount(2),
		)

		// Seat A wins on the points of a Longest Road, so its plaque has left the bank.
		tab(fakeRoom(playing(victoryGame())), "B", s =>
			s
				.expect(css(`${panel("A")} [data-award="won"]`))
				.toHaveText(/^Longest Road\d+$/)
				.expect(css('[data-slot="open-award"]'))
				.toHaveCount(1),
		)
	})

	it("shows an award with its new holder once its plaque has flown there", () => {
		const { model } = rollingRoom({
			table: playing(victoryGame()),
			dice: [],
			watching: everySeat,
		}).watched("A")

		const won = css('#seat-A [data-race="longest-road"][data-award="won"]')

		const plaque = {
			id: "9-0",
			card: "longest-road",
			from: { kind: "bank" },
			to: { kind: "seat", seat: "A" },
			wait: 0,
			faceDown: false,
		} as const

		sceneOf({
			model: { ...model, flights: [plaque] },
			steps: s => s.expect(won).toBeAbsent().pipe(landCards).expect(won).toExist(),
		})
	})

	it("ticks for a card seen to land, and for no other", () => {
		const { model } = rollingRoom({
			table: playing(rollGame),
			dice: [],
			watching: everySeat,
		}).watched("A")

		const flight = {
			id: "9-0",
			card: "wool",
			from: { kind: "bank" },
			to: { kind: "seat", seat: "A" },
			wait: 0,
			faceDown: false,
		} as const

		const lands = (card: Flight["card"], flown: boolean, steps: (s: Tab) => Tab = s => s) =>
			sceneOf({
				model: { ...model, flights: [{ ...flight, card }] },
				steps: s =>
					s
						.mounted(flyingCards, FlyCard, Message.LandedCard({ id: flight.id, flown }))
						.pipe(steps)
						.expect(flyingCards)
						.toBeAbsent(),
			})

		// A scene ends with nothing pending, so the two that play no sound need no answer.
		lands("wool", true, s => s.resolve(PlaySounds, Component.noop))
		lands("wool", false)
		lands("longest-road", true)
	})

	it("wins on a road bought through the room, focusing the announcement", () => {
		const { game, attempt } = winningRoadPurchase()

		// Abort the test when the fixture does not reach the required state.
		if (attempt.target.kind !== "road") throw new Error("Expected a road")
		const { edge } = attempt.target
		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s
				.click(css("#build-road"))
				.pipe(focusing(BoardTargets))
				.click(place(edge))
				.pipe(seatRoom.answersFocusing(1, TurnStatus))
				.expect(css('[aria-label="Game log"]'))
				.toHaveText("You won with 10 pointsYou won the Longest RoadYou placed a Road")
				.expect(css("#turn-status"))
				.toHaveText("You won with 10 points")
				.expect(css("#play-again"))
				.toHaveText("Play again")
				.expect(role("button", { name: turnControls }))
				.toHaveCount(0)
				.pipe(noTargets),
		)
	})
})

describe("seven", () => {
	it("tells a seat how far its hand is over the limit, until it is not", () => {
		const room = fakeRoom(playing(discardGame()))
		const overLimit = css('[data-slot="over-limit"]')

		tab(room, "C", (s, seatRoom) =>
			s
				.expect(overLimit)
				.toHaveText("9 cards, 2 over the limit")
				.pipe(discards(room, "C", { lumber: 2, wool: 2 }), seatRoom.answersFocusing(1, TurnStatus))
				.expect(overLimit)
				.toHaveCount(0),
		)

		// Five cards are under it.
		tab(room, "A", s => s.expect(overLimit).toHaveCount(0))
	})

	it("takes each discard in its own seat's tab, the later roster seat first, then hands the robber to the roller", () => {
		const room = fakeRoom(playing(discardGame()))

		tab(room, "B", s =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Discard 5 cards from your hand")
				.expect(css("#discard-brick"))
				.toExist(),
		)

		tab(room, "C", (s, seatRoom) =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Discard 4 cards from your hand")
				.pipe(discards(room, "C", { lumber: 2, wool: 2 }), seatRoom.answersFocusing(1, TurnStatus))
				.expect(text("You discarded 4 cards"))
				.toExist()
				.expect(css("#turn-status"))
				.toHaveText("Blue must discard")
				.expect(css("#discard-brick"))
				.toHaveCount(0),
		)

		tab(room, "B", (s, seatRoom) =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Discard 5 cards from your hand")
				.pipe(
					discards(room, "B", { lumber: 2, wool: 2, grain: 1 }),
					seatRoom.answersFocusing(1, TurnStatus),
				)
				.expect(text("You discarded 5 cards"))
				.toExist()
				.expect(css("#discard-brick"))
				.toHaveCount(0)
				.expect(ownHand)
				.toHaveText(handText({ lumber: 0, wool: 0, grain: 1, brick: 2, ore: 2 })),
		)

		tab(room, "A", s =>
			s.expect(css("#turn-status")).toHaveText("Move the robber").expect(places).toHaveCount(18),
		)
	})

	it("steals at once where one opponent has cards, named only to the thief and its victim, then resumes the roller's actions", () => {
		const robber = robberGame()

		const target = Option.getOrThrow(
			Array.findFirst(victimGame().board.hexes, hex => hex.id === victimGame().robber),
		).id

		const room = fakeRoom(playing(robber))

		tab(room, "A", (s, seatRoom) =>
			s
				.click(place(target))
				.pipe(seatRoom.answersFocusing(1, ActionPanel))
				.expect(css("#victim-0"))
				.toBeAbsent()
				.expect(text("You moved the robber"))
				.toExist()
				.expect(text(/^You stole 1 \w+ from Blue$/))
				.toExist()
				.expect(role("button", { name: "End turn" }))
				.toExist()
				.expect(role("button", { name: "Roll the dice" }))
				.toHaveCount(0),
		)
	})

	it("asks whom to rob where two opponents have cards", () => {
		const base = robberGame()

		const robber = Game.make({
			...base,
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: { lumber: 0, wool: 0, grain: 0, brick: 1, ore: 1 },
			})),
		})

		const target = Option.getOrThrow(
			Array.findFirst(
				robber.board.hexes,
				hex =>
					hex.id !== robber.robber &&
					Array.every(["B", "C"] as const, seat =>
						Array.some(robber.buildings, b => b.seat === seat && hex.vertices.includes(b.vertex)),
					),
			),
		).id

		tab(fakeRoom(playing(robber)), "A", (s, seatRoom) =>
			s
				.click(place(target))
				.pipe(seatRoom.answersFocusing(1, VictimButton.at(0)))
				.expect(text("You moved the robber"))
				.toExist()
				.click(role("button", { name: "Orange, 2 cards" }))
				.pipe(seatRoom.answersFocusing(2, ActionPanel))
				.expect(text(/^You stole 1 \w+ from Orange$/))
				.toExist(),
		)
	})
})

describe("the bank and the pieces left", () => {
	const bank = css('[data-slot="bank"] dl')

	/** What this seat's tray says it has yet to build, road first. */
	const showsLeft = (road: number, settlement: number, city: number) => (s: Tab) =>
		Array.reduce(
			[
				["road", road],
				["settlement", settlement],
				["city", city],
			] as const,
			s,
			(at, [piece, count]) =>
				at.expect(css(`[data-piece="${piece}"] [data-slot="left"]`)).toHaveText(String(count)),
		)

	it("shows both on every seat's screen, during placement and on any turn", () => {
		const setup = createSetup({ board: rollGame.board, seatCount: 3, generation: 0 })

		for (const seat of everySeat)
			tab(fakeRoom({ kind: "placing", setup }), seat, s =>
				s
					.expect(bank)
					.toHaveText("lumber19brick19wool19grain19ore19development cards25")
					.pipe(showsLeft(15, 5, 4)),
			)

		const game = purchaseGame()
		const { bank: held, deck } = projectFor({ game, viewer: "B" })
		const cards = Option.getOrThrow(held)
		const unsold = Option.getOrThrow(deck)

		for (const seat of everySeat)
			tab(fakeRoom(playing(game)), seat, s =>
				s
					.expect(bank)
					.toHaveText(
						`${Array.join(
							Array.map(Resource.literals, resource => `${resource}${cards[resource]}`),
							"",
						)}development cards${unsold}`,
					)
					.pipe(showsLeft(13, 3, 4)),
			)
	})

	it("shows how thick each pile is, and no count where the rules hide them", () => {
		const game = purchaseGame()
		const { piles } = projectFor({ game, viewer: "B" })

		const hidden = Game.make({ ...game, rules: { ...game.rules, bankHidden: true } })

		for (const table of [game, hidden])
			for (const seat of everySeat)
				tab(fakeRoom(playing(table)), seat, s => {
					for (const resource of Resource.literals)
						s.expect(css(`[data-resource="${resource}"] [data-pile-size]`)).toHaveAttribute(
							"data-pile-size",
							String(piles[resource]),
						)

					return s
						.expect(css('[data-pile="development"] [data-pile-size]'))
						.toHaveAttribute("data-pile-size", String(piles.development))
				})

		tab(fakeRoom(playing(hidden)), "B", s =>
			s.expect(bank).toHaveText(/^lumber[^\d?]*development cardsa thick pile$/),
		)
	})

	it("counts a piece down when it is built", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		const city = Option.getOrThrow(
			Array.findFirst(turn.builds, ({ target }) => target.kind === "city"),
		)

		const built = attemptTurn({ game, attempt: city })

		// A rejected fixture action must abort the test.
		if (built.kind !== "accepted") throw new Error(built.reason.kind)
		const room = fakeRoom(playing(built.game))

		tab(room, "A", s => s.pipe(showsLeft(13, 4, 3)))

		// The others read the same counts at that seat's place.
		tab(room, "B", s =>
			s
				.expect(css(`${panel("A")} [data-slot="pieces-left"]`))
				.toHaveText("13 roads4 settlements3 cities"),
		)
	})
})

describe("negotiation", () => {
	it("opens a table offer, collects live accepts and counters, and lets the offeror confirm a partner", () => {
		const base = purchaseGame()

		const game = Game.make({
			...base,
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 },
			})),
		})

		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s
				.pipe(proposes(room, "A", { brick: 1 }, { ore: 1 }), seatRoom.answers(1))
				.expect(css('#own-offer [data-slot="offer-terms"]'))
				.toHaveText("You get1 oreYou give1 brick")
				.expect(text("Blue is thinking"))
				.toExist()
				.expect(text("Orange is thinking"))
				.toExist(),
		)

		tab(room, "B", (s, seatRoom) =>
			s
				.pipe(counters(room, "B", { brick: 2 }, { ore: 1 }), seatRoom.answers(1))
				.expect(css('[data-slot="trade-status"]'))
				.toHaveText("You countered: you get 2 brick, you give 1 ore"),
		)

		tab(room, "C", (s, seatRoom) =>
			s
				.click(css("#trade-accept"))
				.pipe(seatRoom.answers(1))
				.expect(css('[data-slot="trade-status"]'))
				.toHaveText("You accepted. Red has the last word.")
				.expect(css("#trade-accept"))
				.toBeAbsent()
				.expect(css("#trade-close-recipient"))
				.toHaveAttribute("aria-disabled", false),
		)

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(css('[data-answer="countered"]'))
				.toHaveText(/Blue counters you get 1 ore, you give 2 brick/)
				.expect(css("#own-offer #trade-confirm-B"))
				.toHaveText("Trade with Blue")
				.expect(css("#trade-counter-B"))
				.toHaveText("Counter")
				.expect(text("Deal!"))
				.toExist()
				.expect(css("#trade-confirm-C"))
				.toHaveText("Trade with Orange")
				.click(css("#trade-confirm-B"))
				.pipe(seatRoom.answers(1))
				.expect(role("button", { name: "End turn" }))
				.toExist()
				.expect(ownHand)
				.toHaveText(handText({ lumber: 3, wool: 3, grain: 3, brick: 1, ore: 4 })),
		)

		tab(room, "B", s =>
			s.expect(ownHand).toHaveText(handText({ lumber: 3, wool: 3, grain: 3, brick: 5, ore: 2 })),
		)

		tab(room, "C", s =>
			s.expect(ownHand).toHaveText(handText({ lumber: 3, wool: 3, grain: 3, brick: 3, ore: 3 })),
		)
	})

	it("lets respondents switch between accept, decline, and counter while the offer stays open", () => {
		const room = fakeRoom(playing(stockedGame()))

		tab(room, "A", (s, seatRoom) =>
			s.pipe(proposes(room, "A", { brick: 1 }, { ore: 1 }), seatRoom.answers(1)),
		)

		tab(room, "B", (s, seatRoom) =>
			s
				.click(css("#trade-close-recipient"))
				.pipe(seatRoom.answers(1))
				.expect(css('[data-slot="trade-status"]'))
				.toHaveText("You declined")
				.expect(css("#trade-close-recipient"))
				.toBeAbsent()
				.expect(css("#trade-accept"))
				.toHaveAttribute("aria-disabled", false)
				.click(css("#trade-accept"))
				.pipe(seatRoom.answers(2))
				.expect(css('[data-slot="trade-status"]'))
				.toHaveText("You accepted. Red has the last word.")
				.expect(css("#trade-accept"))
				.toBeAbsent()
				.expect(css("#trade-close-recipient"))
				.toHaveAttribute("aria-disabled", false),
		)
	})

	it("disables accepting an unaffordable counteroffer and lets the offeror replace the offer", () => {
		const base = purchaseGame()

		const game = Game.make({
			...base,
			seats: Array.map(base.seats, seat =>
				seat.id === "B"
					? { ...seat, hand: { brick: 1, lumber: 1, wool: 1, grain: 1, ore: 1 } }
					: seat,
			),
		})

		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s.pipe(proposes(room, "A", { brick: 1 }, { ore: 1 }), seatRoom.answers(1)),
		)

		tab(room, "B", (s, seatRoom) =>
			s.pipe(counters(room, "B", { brick: 10 }, { ore: 1 }), seatRoom.answers(1)),
		)

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(css("#trade-confirm-B"))
				.toHaveAttribute("aria-disabled", "true")
				.expect(text("You don't have those cards."))
				.toExist()
				.pipe(proposes(room, "A", { lumber: 1 }, { ore: 1 }), seatRoom.answers(1))
				.expect(css('#own-offer [data-slot="offer-terms"]'))
				.toHaveText("You get1 oreYou give1 lumber")
				.expect(text("Blue is thinking"))
				.toExist(),
		)
	})

	it("explains an unaffordable offer, closes when everyone declines, and lets the offeror cancel", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))

		tab(room, "A", (s, seatRoom) =>
			s.pipe(proposes(room, "A", { brick: 1 }, { ore: 19 }), seatRoom.answers(1)),
		)

		tab(room, "B", (s, seatRoom) =>
			s
				.expect(css('[data-slot="lacking"]'))
				.toHaveText("You have no ore to give.")
				.expect(css("#trade-accept"))
				.toHaveCount(0)
				.click(css("#trade-close-recipient"))
				.pipe(seatRoom.answers(1)),
		)

		tab(room, "C", (s, seatRoom) =>
			s.click(css("#trade-close-recipient")).pipe(seatRoom.answers(1)),
		)

		tab(room, "A", (s, seatRoom) =>
			s
				.expect(role("button", { name: "End turn" }))
				.toExist()
				.expect(ownHand)
				.toHaveText(handText(handOf(game, "A")))
				.pipe(proposes(room, "A", { brick: 1 }, { ore: 19 }), seatRoom.answers(1))
				.click(css("#trade-close-proposer"))
				.pipe(seatRoom.answers(2))
				.expect(role("button", { name: "End turn" }))
				.toExist(),
		)
	})
})

/** A tab whose seat holds no development card names none, in its log or anywhere else. */
const namesNoCard = (s: Tab) => {
	assert(Locator.textOf(s.root)).not.toMatch(
		/Knight(?!s)|Road Building|Year of Plenty|Monopoly|Victory Point/,
	)

	return s
}

describe("development cards", () => {
	it("lists a bought card in its buyer's tab at once and off turn, and names it nowhere else", () => {
		const game = purchaseGame()
		const room = rollingRoom({ table: playing(game), dice: [[2, 2]], watching: everySeat })

		/** The tab `seat` has watched since before the purchase, its log included. */
		const watching = (seat: SeatId, steps: (s: Tab) => Tab) =>
			sceneOf({ model: room.watched(seat).model, steps })

		tab(room, "A", (s, seatRoom) =>
			s
				.click(css("#buy-development"))
				.pipe(seatRoom.answers(1))
				.expect(gameLog)
				.toHaveText("You bought a Knight")
				.expect(css('[data-slot="development-cards"] li'))
				.toHaveText("Knight. Next turn")
				.expect(css("#card-knight-new"))
				.toExist(),
		)

		for (const seat of ["B", "C"] as const)
			watching(seat, s =>
				s
					.pipe(namesNoCard)
					.expect(gameLog)
					.toHaveText("Red bought a development card")
					.expect(css(`${panel("A")} [data-slot="development"]`))
					.toHaveText("1"),
			)

		tab(room, "A", (s, seatRoom) =>
			s.click(role("button", { name: "End turn" })).pipe(seatRoom.answersFocusing(1, TurnStatus)),
		)

		tab(room, "B", (s, seatRoom) =>
			s.click(role("button", { name: "Roll the dice" })).pipe(seatRoom.answers(1)),
		)

		watching("A", s =>
			s
				.expect(role("img", { name: "Last roll: 2 and 2" }))
				.toExist()
				.expect(css('[data-slot="development-cards"] li'))
				.toHaveText("Knight. Move the robber")
				.expect(css("#card-knight"))
				.toExist(),
		)

		for (const seat of ["B", "C"] as const) watching(seat, s => s.pipe(namesNoCard))
	})

	it("keeps a bought card out of the hand until it has flown there", () => {
		const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) => s.click(css("#buy-development")).pipe(seatRoom.answers(1)))

		const { model } = room.watched("A")

		const drawn = {
			id: "9-3",
			card: "knight",
			from: { kind: "deck" },
			to: { kind: "seat", seat: "A" },
			wait: 0,
			faceDown: true,
		} as const

		const held = css('[data-slot="development-cards"] li')

		sceneOf({
			model: { ...model, flights: [drawn] },
			steps: s =>
				s.expect(held).toHaveText("").pipe(landCards).expect(held).toHaveText("Knight. Next turn"),
		})

		sceneOf({
			model: { ...room.watched("B").model, flights: [{ ...drawn, card: "unknown-development" }] },
			steps: s =>
				s
					.expect(css(`${panel("A")} [data-slot="development"]`))
					.toHaveText("0")
					.pipe(landCards)
					.expect(css(`${panel("A")} [data-slot="development"]`))
					.toHaveText("1"),
		})
	})

	for (const beforeRoll of [true, false])
		it(`plays a Knight ${beforeRoll ? "before" : "after"} rolling and resumes without changing the dice`, () => {
			const game = developmentGame({ card: "knight", beforeRoll })

			// Abort the fixture if its required playable card is unavailable.
			const played = Option.getOrThrow(Array.head(playsOf(projectFor({ game, viewer: "A" }))))

			const committed = attemptTurn({ game, attempt: played })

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
					.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt: played }))
					.pipe(seatRoom.answersFocusing(1, BoardTargets))
					.expect(css("#turn-status"))
					.toHaveText("Move the robber")
					.expect(role("button", { name: /^(Roll the dice|End turn)$/ }))
					.toHaveCount(0)
					.click(place(move.target.hex))
					.pipe(seatRoom.answersFocusing(2, beforeRoll ? RollButton : ActionPanel))
					.expect(role("button", { name: beforeRoll ? "Roll the dice" : "End turn" }))
					.toExist()
					.pipe(rolled =>
						beforeRoll
							? rolled.expect(role("img", { name: /^Last roll/ })).toBeAbsent()
							: rolled.expect(role("img", { name: "Last roll: 1 and 1" })).toExist(),
					),
			)
		})

	for (const card of ["year-of-plenty", "monopoly"] as const)
		it(`plays a ${card} choice through the room`, () => {
			const game = developmentGame({ card, beforeRoll: false })

			// Abort the test if its fixture card cannot be played.
			const attempt = Option.getOrThrow(
				Array.findFirst(
					playsOf(projectFor({ game, viewer: "A" })),
					play => play.kind === `play-${card}`,
				),
			)

			const room = fakeRoom(playing(game))

			tab(room, "A", (s, seatRoom) =>
				s
					.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt }))
					.pipe(seatRoom.answers(1))
					.expect(css(`#card-${card}`))
					.toBeAbsent()
					.expect(css('[data-slot="development-cards"] li'))
					.toHaveCount(0),
			)
		})

	it("requires both free roads, places the second the room projects, and returns to the roll", () => {
		const game = developmentGame({ card: "road-building", beforeRoll: true })

		// Abort the test if its fixture card cannot be played.
		const played = Option.getOrThrow(
			Array.findFirst(
				playsOf(projectFor({ game, viewer: "A" })),
				play => play.kind === "play-road-building",
			),
		)

		const committed = attemptTurn({ game, attempt: played })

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
				.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt: played }))
				.pipe(seatRoom.answersFocusing(1, BoardTargets))
				.expect(css("#turn-status"))
				.toHaveText("Place a free road")
				.expect(role("button", { name: /^(Roll the dice|End turn)$/ }))
				.toHaveCount(0)
				.click(place(Array.getUnsafe(first.roads, 0).edge))
				.pipe(seatRoom.answersFocusing(2, BoardTargets))
				.expect(css("#turn-status"))
				.toHaveText("Place a free road")
				.click(place(Array.getUnsafe(second.roads, 0).edge))
				.pipe(seatRoom.answersFocusing(3, RollButton))
				.expect(role("button", { name: "Roll the dice" }))
				.toExist()
				.pipe(noTargets),
		)
	})

	it("ends free roads by itself when the last road is placed, and offers no play with none left", () => {
		const game = limitedRoadGame(14)

		// Abort the fixture if its required playable card is unavailable.
		const played = Option.getOrThrow(Array.head(playsOf(projectFor({ game, viewer: "A" }))))

		const committed = attemptTurn({ game, attempt: played })

		// A rejected fixture action must abort the test.
		if (committed.kind !== "accepted") throw new Error("Expected free roads")
		const free = projectFor({ game: committed.game, viewer: "A" }).turn

		// Abort the test when the fixture does not reach the required state.
		if (free.kind !== "free-roads") throw new Error("Expected free road")

		tab(fakeRoom(playing(game)), "A", (s, seatRoom) =>
			s
				.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt: played }))
				.pipe(seatRoom.answers(1))
				.click(place(Array.getUnsafe(free.roads, 0).edge))
				.pipe(seatRoom.answersFocusing(2, ActionPanel))
				.expect(role("button", { name: "End turn" }))
				.toExist()
				.pipe(noTargets),
		)

		assert(playsOf(projectFor({ game: limitedRoadGame(15), viewer: "A" }))).toEqual([])
	})

	it("offers year-of-plenty only the cards the bank holds, and no play from an empty bank", () => {
		const scarce = scarcePlentyGame(1)

		// Abort the test if the bank's one card cannot be taken.
		const attempt = Option.getOrThrow(
			Array.findFirst(
				playsOf(projectFor({ game: scarce, viewer: "A" })),
				play => play.kind === "play-year-of-plenty",
			),
		)

		tab(fakeRoom(playing(scarce)), "A", (s, seatRoom) =>
			s
				.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt }))
				.pipe(seatRoom.answers(1))
				.expect(ownHand)
				.toHaveText(handText({ lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 }))
				.expect(css("#card-year-of-plenty"))
				.toBeAbsent(),
		)

		tab(fakeRoom(playing(scarcePlentyGame(0))), "A", s =>
			s
				.expect(css('[data-slot="development-cards"] li'))
				.toHaveText("Year of Plenty. Take any 2 cards"),
		)
	})

	it("wins on a bought hidden point and announces the exact totals to every seat", () => {
		const room = fakeRoom(playing(winningDevelopmentPurchase()))

		tab(room, "A", (s, seatRoom) =>
			s
				.click(css("#buy-development"))
				.pipe(seatRoom.answersFocusing(1, TurnStatus))
				.expect(css("#turn-status"))
				.toHaveText("You won with 10 points, 2 from Victory Point cards")
				.expect(css("#buy-development"))
				.toBeAbsent()
				.expect(role("button", { name: "End turn" }))
				.toBeAbsent(),
		)

		tab(room, "B", s =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Red won with 10 points, 2 from Victory Point cards"),
		)
	})

	for (const card of ["knight", "road-building"] as const)
		it(`stops a winning ${card} before any further step`, () => {
			const { attempt } = winningRoadPurchase()

			// Abort the test when the fixture does not reach the required state.
			if (attempt.target.kind !== "road") throw new Error("Expected a road")
			const { edge } = attempt.target
			const game = winningDevelopmentAction(card)
			// Abort the fixture if its card cannot be played.
			const played = Option.getOrThrow(Array.head(playsOf(projectFor({ game, viewer: "A" }))))

			tab(fakeRoom(playing(game)), "A", (s, seatRoom) =>
				(card === "road-building"
					? s
							.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt: played }))
							.pipe(seatRoom.answersFocusing(1, BoardTargets))
							.click(place(edge))
							.pipe(seatRoom.answersFocusing(2, TurnStatus))
					: s
							.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt: played }))
							.pipe(seatRoom.answersFocusing(1, TurnStatus))
				)
					.expect(css("#turn-status"))
					.toHaveText("You won with 10 points")
					.pipe(noTargets)
					.expect(role("button", { name: "Roll the dice" }))
					.toBeAbsent()
					.pipe(noTargets),
			)
		})
})

const gameLog = css('[aria-label="Game log"]')

/** A seat as a viewer's log names it at the start of a line. */
const named = (viewer: SeatId, seat: SeatId) => (viewer === seat ? "You" : colorName(seat))

/** Each watched seat's tab shows exactly `lines(seat)` in its game log, the newest on top. */
const logsRead = (
	room: FakeRoom,
	seats: ReadonlyArray<SeatId>,
	lines: (seat: SeatId) => ReadonlyArray<string>,
) => {
	for (const seat of seats)
		sceneOf({
			model: room.watched(seat).model,
			steps: s => s.expect(gameLog).toHaveText(Array.join(Array.reverse(lines(seat)), "")),
		})
}

/** The ref keys the room's pushed views focused in a watched seat's tab, in order. Only focus and audio commands may be issued. */
const pushedFocus = (room: FakeRoom, seat: SeatId) =>
	Array.map(
		Array.filter(
			room.watched(seat).commands,
			({ name }) => name !== PlaySounds.key && name !== StopSound.key && name !== ShowNews.key,
		),
		command => command.pipe(focusOf, Option.getOrThrow),
	)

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

describe("focus on views the room pushes", () => {
	// No answered action lands on these, so the steps above never require them to be shown.
	it("shows the discard hand, the decline button and the status banner that focus can land on", () => {
		tab(fakeRoom(playing(discardGame())), "C", s =>
			s.expect(refOf(DiscardHand)).toExist().expect(refOf(StatusBanner)).toExist(),
		)

		tab(fakeRoom(playing(offerGame())), "B", s =>
			s.expect(refOf(TradeClose.at("recipient"))).toExist(),
		)
	})

	it("leaves a seat that already owes a discard alone, then focuses the roller's robber", () => {
		const room = rollingRoom({ table: playing(discardGame()), dice: [], watching: everySeat })

		tab(room, "C", (s, seatRoom) =>
			s.pipe(discards(room, "C", { lumber: 2, wool: 2 }), seatRoom.answers(1)),
		)

		// Seat B already held its own discard, so seat C's discard moves nobody's focus.
		assert(pushedFocus(room, "B")).toEqual([])
		assert(pushedFocus(room, "A")).toEqual([])

		tab(room, "B", (s, seatRoom) =>
			s.pipe(discards(room, "B", { lumber: 2, wool: 2, grain: 1 }), seatRoom.answers(1)),
		)

		assert(pushedFocus(room, "A")).toEqual([BoardTargets.key])
		assert(pushedFocus(room, "B")).toEqual([])
		assert(pushedFocus(room, "C")).toEqual([])
		logsRead(room, everySeat, viewer => [
			`${named(viewer, "C")} discarded 4 cards`,
			`${named(viewer, "B")} discarded 5 cards`,
		])
	})

	it("focuses pending respondents on an open offer and focuses the offeror once someone accepts", () => {
		const room = rollingRoom({ table: playing(stockedGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s.pipe(proposes(room, "A", { brick: 1 }, { ore: 1 }), seatRoom.answers(1)),
		)

		assert(pushedFocus(room, "B")).toEqual([TradeClose.at("recipient").key])
		assert(pushedFocus(room, "C")).toEqual([TradeClose.at("recipient").key])
		assert(pushedFocus(room, "A")).toEqual([])

		tab(room, "B", (s, seatRoom) =>
			s.click(css("#trade-close-recipient")).pipe(seatRoom.answers(1)),
		)

		// Seat B declining leaves C already waiting and gives A no confirmations yet.
		assert(pushedFocus(room, "A")).toEqual([])
		assert(pushedFocus(room, "C")).toEqual([TradeClose.at("recipient").key])

		tab(room, "C", (s, seatRoom) => s.click(css("#trade-accept")).pipe(seatRoom.answers(1)))

		// Seat C accepting hands A a confirmation, so C's answer takes focus; B already responded.
		assert(pushedFocus(room, "A")).toEqual([TradeAnswer.at("C").key])
		assert(pushedFocus(room, "B")).toEqual([TradeClose.at("recipient").key])
	})
})

describe("log in every tab", () => {
	it("logs a bank exchange with its counts in every tab", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		// Abort the test if the fixture has no required candidate.
		const attempt = Option.getOrThrow(Array.head(turn.maritime))
		const room = rollingRoom({ table: playing(game), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s.childEmit(TradeDraft, TradeDraftEvents.Submitted({ attempt })).pipe(seatRoom.answers(1)),
		)

		logsRead(room, everySeat, viewer => [
			`${named(viewer, "A")} traded ${formatCards(attempt.terms.give)} for ${formatCards(attempt.terms.receive)} with the bank`,
		])
	})

	it("logs a purchase in every tab and names the card only to its buyer", () => {
		const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) => s.click(css("#buy-development")).pipe(seatRoom.answers(1)))

		logsRead(room, everySeat, viewer => [
			viewer === "A" ? "You bought a Knight" : "Red bought a development card",
		])
	})

	for (const card of ["knight", "road-building"] as const)
		it(`names a played ${card} in every tab`, () => {
			const game = developmentGame({ card, beforeRoll: false })
			// Abort the fixture if its card cannot be played.
			const played = Option.getOrThrow(Array.head(playsOf(projectFor({ game, viewer: "A" }))))
			const room = rollingRoom({ table: playing(game), dice: [], watching: everySeat })

			tab(room, "A", (s, seatRoom) =>
				s
					.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt: played }))
					.pipe(seatRoom.answers(1)),
			)

			logsRead(room, everySeat, viewer => [
				`${named(viewer, "A")} played ${card === "knight" ? "a Knight" : "Road Building"}`,
			])
		})

	for (const card of ["year-of-plenty", "monopoly"] as const)
		it(`names a played ${card} in every tab, and the cards it brought`, () => {
			const game = developmentGame({ card, beforeRoll: false })

			// Abort the test if its fixture card cannot be played.
			const attempt = Option.getOrThrow(
				Array.findFirst(
					playsOf(projectFor({ game, viewer: "A" })),
					play => play.kind === `play-${card}`,
				),
			)

			const room = rollingRoom({ table: playing(game), dice: [], watching: everySeat })

			tab(room, "A", (s, seatRoom) =>
				s.childEmit(CardChoice, CardChoiceEvents.Submitted({ attempt })).pipe(seatRoom.answers(1)),
			)

			const before = handOf(game, "A")

			const after = room.table()

			// Abort the test when the room left the game.
			if (after.kind !== "playing") throw new Error("Expected a game")

			/** The cards a seat gave up or gained. */
			const moved = (seat: SeatId, sign: 1 | -1) => {
				const old = handOf(game, seat)
				const now = handOf(after.game, seat)

				return cardsOf(resource => Math.max(0, sign * (now[resource] - old[resource])))
			}

			/** What playing the card brought, as each log says it. */
			const brought = (viewer: SeatId) =>
				card === "year-of-plenty"
					? [`${named(viewer, "A")} got ${formatCards(moved("A", 1))}`]
					: Array.map(
							Array.filter(["B", "C"] as const, seat => cardCount(moved(seat, -1)) > 0),
							seat =>
								`${named(viewer, "A")} took ${formatCards(moved(seat, -1))} from ${viewer === seat ? "you" : colorName(seat)}`,
						)

			assert(cardCount(handOf(after.game, "A"))).toBeGreaterThan(cardCount(before))

			logsRead(room, everySeat, viewer => [
				`${named(viewer, "A")} played ${
					attempt.kind === "play-monopoly" ? `Monopoly on ${attempt.resource}` : "Year of Plenty"
				}`,
				...brought(viewer),
			])
		})

	it("logs a cancelled offer in every tab", () => {
		const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s.pipe(proposes(room, "A", { brick: 1 }, { ore: 19 }), seatRoom.answers(1)),
		)

		tab(room, "A", (s, seatRoom) => s.click(css("#trade-close-proposer")).pipe(seatRoom.answers(1)))

		logsRead(room, everySeat, viewer => [
			`${named(viewer, "A")} offered 1 brick for 19 ore`,
			`${named(viewer, "A")} cancelled the offer`,
		])
	})

	it("logs each decline and the auto-close when everyone declines in every tab", () => {
		const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s.pipe(proposes(room, "A", { brick: 1 }, { ore: 19 }), seatRoom.answers(1)),
		)

		tab(room, "B", (s, seatRoom) =>
			s.click(css("#trade-close-recipient")).pipe(seatRoom.answers(1)),
		)

		tab(room, "C", (s, seatRoom) =>
			s.click(css("#trade-close-recipient")).pipe(seatRoom.answers(1)),
		)

		logsRead(room, everySeat, viewer => [
			`${named(viewer, "A")} offered 1 brick for 19 ore`,
			`${named(viewer, "B")} declined`,
			`${named(viewer, "C")} declined`,
			"Everyone declined the offer",
		])
	})

	it("logs an accepted and confirmed trade in every tab", () => {
		const room = rollingRoom({ table: playing(stockedGame()), dice: [], watching: everySeat })

		tab(room, "A", (s, seatRoom) =>
			s.pipe(proposes(room, "A", { brick: 1 }, { ore: 1 }), seatRoom.answers(1)),
		)

		tab(room, "B", (s, seatRoom) => s.click(css("#trade-accept")).pipe(seatRoom.answers(1)))

		tab(room, "A", (s, seatRoom) => s.click(css("#trade-confirm-B")).pipe(seatRoom.answers(1)))

		logsRead(room, everySeat, viewer => [
			`${named(viewer, "A")} offered 1 brick for 1 ore`,
			`${named(viewer, "B")} accepted the offer`,
			`${named(viewer, "A")} traded 1 brick for 1 ore with ${viewer === "B" ? "you" : "Blue"}`,
		])
	})
})
