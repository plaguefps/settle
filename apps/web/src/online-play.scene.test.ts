import {
	attemptTurn,
	createSetup,
	Game,
	projectFor,
	projectSetup,
	type Game as GameState,
	type SeatId,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Record, Schema } from "effect"
import {
	all,
	change,
	click,
	Command,
	CustomElement,
	expect,
	expectAll,
	find,
	given,
	role,
	scene,
	selector,
	Subscription,
	text,
	type as typeInput,
	type SceneSimulation,
	type SceneStep,
} from "foldkit/scene"
import { describe, expect as assert, it } from "vite-plus/test"
import {
	developmentGame,
	limitedRoadGame,
	scarcePlentyGame,
	winningDevelopmentAction,
	winningDevelopmentPurchase,
} from "../test/development-fixture"
import { completedSetup, purchaseGame } from "../test/game-fixture"
import { discardGame, robberGame, victimGame } from "../test/online-fixture"
import {
	fakeRoom,
	rollingRoom,
	roomAnswers,
	roomAnswersFocusing,
	type FakeRoom,
	type Table,
} from "../test/online-room"
import { victoryGame, winningRoadPurchase } from "../test/victory-fixture"
import { BoardElement } from "./board"
import { BoardProjection } from "./board-renderer"
import { developmentAttempts } from "./development-view"
import { onlineView } from "./lobby-view"
import { Message } from "./message"
import { FocusOnline, type OnlineModel } from "./online"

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

const tab = (
	room: FakeRoom,
	viewer: SeatId,
	...steps: ReadonlyArray<SceneStep<OnlineModel, Message, never>>
) => scene({ update: room.update, view: onlineView }, given(room.tab(viewer)), ...steps)

const boardTargets = (simulation: SceneSimulation<OnlineModel, Message, never>) => {
	// A missing board element must fail the scene assertion.
	const board = Option.getOrThrow(find(simulation.html, "settle-board"))

	return Schema.decodeSync(BoardProjection)(board.data?.props?.projection).pieces.targets
}

const noTargets = (simulation: SceneSimulation<OnlineModel, Message, never>) => {
	assert(boardTargets(simulation)).toEqual([])

	return simulation
}

const turnControls = /^(Roll dice|End turn|Build road|Build settlement|Build city|Exchange cards)$/

describe("online setup", () => {
	it("renders this seat's placement and keeps a renderer failure alert through the room's next view", () => {
		const setup = createSetup({ board: purchaseGame().board, seatCount: 3, generation: 0 })
		const progress = projectSetup(setup).progress

		// The first step of a fresh setup is seat A's settlement.
		if (progress.kind !== "settlement") throw new Error("Expected a settlement")
		const room = fakeRoom({ kind: "placing", setup })

		tab(
			room,
			"A",
			expect(role("heading", { name: "Initial placement" })).toExist(),
			expect(text("Settlement target for seat A")).toExist(),
			CustomElement.emit(BoardElement, "settle-board", "render-failed", {
				message: "Dead renderer",
			}),
			change(selector("#placement-target"), Array.getUnsafe(progress.legalVertices, 0)),
			click(role("button", { name: "Place settlement" })),
			roomAnswers(1),
			expect(
				text(`Seat A placed a settlement at ${Array.getUnsafe(progress.legalVertices, 0)}.`),
			).toExist(),
			expect(role("alert")).toHaveText("Dead renderer"),
		)

		tab(room, "B", expect(text("Waiting for seat A")).toExist())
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

			tab(
				room,
				"A",
				change(selector("#placement-target"), last.edge),
				click(role("button", { name: "Place road" })),
				roomAnswersFocusing(1, "#roll"),
				expect(text("Initial placement complete.")).toExist(),
				expect(role("button", { name: "Roll dice" })).toExist(),
				expect(selector("#turn-status")).toHaveText("Seat A. Roll the dice."),
				expectAll(all.selector("#placement-target")).toHaveCount(0),
				expectAll(all.selector(".supply")).toHaveCount(count),
			)

			for (const seat of Array.take(["A", "B", "C", "D"] as const, count))
				tab(
					room,
					seat,
					expect(selector(`${panel(seat)} .supply`)).toHaveText(
						"Supply remaining: 3 settlements, 13 roads, 4 cities.",
					),
					expectAll(all.selector(".seat-summary dl")).toHaveCount(1),
					expectAll(all.role("button", { name: "Roll dice" })).toHaveCount(seat === "A" ? 1 : 0),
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

		tab(
			room,
			"A",
			click(role("button", { name: "Roll dice" })),
			roomAnswersFocusing(1, "#maritime-pair"),
			expect(text("Seat A rolled 2 + 2 = 4.")).toExist(),
			expect(selector(`${panel("A")} dl`)).toHaveText(handText(rolled.A)),
			expect(selector(`${panel("C")} .hand-count`)).toHaveText(
				`${cardCount(rolled.C)} cards in hand`,
			),
			expect(selector("#turn-status")).toHaveText("Seat A. Build, trade or end turn."),
			click(role("button", { name: "End turn" })),
			roomAnswersFocusing(2, "#turn-status"),
			expect(text("Seat A ended turn. Seat B to roll.")).toExist(),
		)

		tab(
			room,
			"B",
			expect(role("button", { name: "Roll dice" })).toExist(),
			expect(selector(`${panel("B")} dl`)).toHaveText(handText(rolled.B)),
		)

		tab(
			room,
			"C",
			expect(selector(`${panel("C")} dl`)).toHaveText(handText(rolled.C)),
			expect(selector(`${panel("A")} .hand-count`)).toHaveText(
				`${cardCount(rolled.A)} cards in hand`,
			),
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

		tab(
			room,
			"A",
			click(role("button", { name: "Roll dice" })),
			roomAnswers(1),
			expect(selector(`${panel("A")} dl`)).toHaveText(
				handText({ ...before, wool: before.wool + 2 }),
			),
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

		tab(
			room,
			"A",
			click(role("button", { name: "Roll dice" })),
			roomAnswersFocusing(1, "#placement-target"),
			expect(selector("#turn-status")).toHaveText(
				"Seat A rolled seven. Move the robber to a different hex.",
			),
			expectAll(all.role("button", { name: turnControls })).toHaveCount(0),
		)

		for (const seat of ["A", "B", "C"] as const)
			tab(
				room,
				seat,
				expect(selector(`${panel(seat)} dl`)).toHaveText(handText(handOf(game, seat))),
				...Array.map(
					Array.filter(["A", "B", "C"] as const, other => other !== seat),
					other =>
						expect(selector(`${panel(other)} .hand-count`)).toHaveText(
							`${cardCount(handOf(game, other))} cards in hand`,
						),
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

			tab(
				room,
				"A",
				change(selector("#build-kind"), kind),
				change(selector("#placement-target"), target),
				click(role("button", { name: `Build ${kind}` })),
				roomAnswers(1),
				expect(text(`Seat A placed a ${kind} at ${target}.`)).toExist(),
				expect(selector(`${panel("A")} .owned-pieces`)).toHaveText(new RegExp(target)),
				expect(selector(`${panel("A")} dl`)).toHaveText(handText(paid)),
			)

			tab(
				room,
				"B",
				expect(selector(`${panel("A")} .owned-pieces`)).toHaveText(new RegExp(target)),
				expect(selector(`${panel("A")} .hand-count`)).toHaveText(
					`${cardCount(paid)} cards in hand`,
				),
			)
		})

	it("shows this seat's own resources and only card counts for the others, before and after its turn", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))

		const count = (seat: SeatId) =>
			Array.reduce(Record.values(handOf(game, seat)), 0, (sum, cards) => sum + cards)

		tab(
			room,
			"A",
			expectAll(all.selector(`${panel("A")} dd`)).toHaveCount(5),
			expect(selector(`${panel("B")} .hand-count`)).toHaveText(`${count("B")} cards in hand`),
			expect(selector(`${panel("C")} .hand-count`)).toHaveText(`${count("C")} cards in hand`),
			expectAll(all.selector(`${panel("B")} dd`)).toHaveCount(0),
			click(role("button", { name: "End turn" })),
			roomAnswers(1),
			expectAll(all.selector(`${panel("A")} dd`)).toHaveCount(5),
			expectAll(all.selector(`${panel("B")} dd`)).toHaveCount(0),
		)

		tab(
			room,
			"B",
			expectAll(all.selector(`${panel("B")} dd`)).toHaveCount(5),
			expect(selector(`${panel("A")} .hand-count`)).toHaveText(`${count("A")} cards in hand`),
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
			tab(
				room,
				viewer,
				expect(
					role("img", {
						name: `Generated base board, seed 2025. 19 terrain hexes, 18 number tokens, 9 ports. Robber on hex ${robber}.`,
					}),
				).toExist(),
				expect(text(`Robber on hex ${robber}.`)).toExist(),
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

		tab(
			room,
			"A",
			change(selector("#maritime-pair"), `${attempt.give}:${attempt.receive}`),
			expect(text(`Pay ${rate} ${attempt.give}. Receive 1 ${attempt.receive}.`)).toExist(),
			click(role("button", { name: "Exchange cards" })),
			roomAnswers(1),
			expect(selector(`${panel("A")} dl`)).toHaveText(
				handText({
					...before,
					[attempt.give]: before[attempt.give] - rate,
					[attempt.receive]: before[attempt.receive] + 1,
				}),
			),
			expectAll(all.role("button", { name: "Exchange cards" })).toHaveCount(0),
			expect(selector("#maritime-pair")).toHaveValue(""),
			click(role("button", { name: "End turn" })),
			roomAnswers(2),
			expectAll(all.role("button", { name: "End turn" })).toHaveCount(0),
		)
	})

	it("announces the winner to every seat and leaves no controls or board targets", () => {
		const room = fakeRoom(playing(victoryGame()))

		for (const viewer of ["A", "B", "C"] as const)
			tab(
				room,
				viewer,
				expect(selector("#turn-status")).toHaveText(
					"Seat A wins with 10 points, including 0 hidden victory points. Game over.",
				),
				expectAll(all.role("button", { name: turnControls })).toHaveCount(0),
				expectAll(all.role("button", { name: /^Propose as seat/ })).toHaveCount(0),
				noTargets,
			)
	})

	it("wins on a road bought through the room, focusing the announcement", () => {
		const { game, attempt } = winningRoadPurchase()

		// Abort the test when the fixture does not reach the required state.
		if (attempt.target.kind !== "road") throw new Error("Expected a road")
		const room = fakeRoom(playing(game))

		tab(
			room,
			"A",
			change(selector("#placement-target"), attempt.target.edge),
			click(role("button", { name: "Build road" })),
			roomAnswersFocusing(1, "#turn-status"),
			expect(text("Seat A wins with 10 points.")).toExist(),
			expect(selector("#turn-status")).toHaveText(
				"Seat A wins with 10 points, including 0 hidden victory points. Game over.",
			),
			expectAll(all.selector("#placement-target")).toHaveCount(0),
			expectAll(all.selector("#build-kind")).toHaveCount(0),
			expectAll(all.selector("#maritime-pair")).toHaveCount(0),
			expectAll(all.role("button", { name: turnControls })).toHaveCount(0),
			noTargets,
		)
	})
})

describe("online seven", () => {
	it("takes each discard in its own seat's tab, in order, then hands the robber to the roller", () => {
		const room = fakeRoom(playing(discardGame()))

		tab(
			room,
			"B",
			expect(selector("#turn-status")).toHaveText("Seat A rolled seven. Seat B must discard."),
			typeInput(selector("#discard-lumber"), "2"),
			typeInput(selector("#discard-wool"), "2"),
			typeInput(selector("#discard-grain"), "1"),
			typeInput(selector("#discard-brick"), "0"),
			typeInput(selector("#discard-ore"), "0"),
			click(role("button", { name: "Discard cards" })),
			roomAnswersFocusing(1, "#turn-status"),
			expect(text("Seat B discarded 5 cards.")).toExist(),
			expectAll(all.selector("#discard-brick")).toHaveCount(0),
			expect(selector(`${panel("B")} dl`)).toHaveText(
				handText({ lumber: 0, wool: 0, grain: 1, brick: 2, ore: 2 }),
			),
		)

		tab(
			room,
			"C",
			expect(selector("#turn-status")).toHaveText("Seat A rolled seven. Seat C must discard."),
			typeInput(selector("#discard-lumber"), "2"),
			typeInput(selector("#discard-wool"), "2"),
			typeInput(selector("#discard-grain"), "0"),
			typeInput(selector("#discard-brick"), "0"),
			typeInput(selector("#discard-ore"), "0"),
			click(role("button", { name: "Discard cards" })),
			roomAnswersFocusing(1, "#turn-status"),
			expectAll(all.selector("#discard-brick")).toHaveCount(0),
		)

		tab(
			room,
			"A",
			expect(selector("#turn-status")).toHaveText(
				"Seat A rolled seven. Move the robber to a different hex.",
			),
			expect(text("Robber hex target")).toExist(),
		)
	})

	it("moves the robber and steals one card, naming no resource, then resumes the roller's actions", () => {
		const robber = robberGame()

		const target = Option.getOrThrow(
			Array.findFirst(victimGame().board.hexes, hex => hex.id === victimGame().robber),
		).id

		const room = fakeRoom(playing(robber))

		tab(
			room,
			"A",
			change(selector("#placement-target"), target),
			click(role("button", { name: "Move robber to hex" })),
			roomAnswersFocusing(1, "#victim-0"),
			expect(text(`The robber moved to ${target}.`)).toExist(),
			click(role("button", { name: /^Steal from seat B/ })),
			roomAnswersFocusing(2, "#maritime-pair"),
			expect(text("Seat A stole 1 card from seat B.")).toExist(),
			expect(role("button", { name: "End turn" })).toExist(),
			expectAll(all.role("button", { name: "Roll dice" })).toHaveCount(0),
		)
	})
})

const focused = (selectorText: string) =>
	Command.resolve(FocusOnline({ selector: selectorText }), Message.CompletedPlacementFocus())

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

		tab(
			room,
			"B",
			click(role("button", { name: "Propose as seat B to seat A" })),
			focused("#trade-give-lumber"),
			typeInput(selector("#trade-give-brick"), "1"),
			typeInput(selector("#trade-receive-ore"), "1"),
			click(role("button", { name: "Send offer" })),
			roomAnswers(1),
			expect(text("Seat B offered seat A give 1 brick; request 1 ore.")).toExist(),
			expectAll(all.selector("#trade-give-brick")).toHaveCount(0),
		)

		tab(
			room,
			"A",
			expectAll(all.role("button", { name: "End turn" })).toHaveCount(0),
			click(role("button", { name: "Counter as seat A" })),
			focused("#trade-give-lumber"),
			typeInput(selector("#trade-give-ore"), "2"),
			typeInput(selector("#trade-receive-brick"), "1"),
			click(role("button", { name: "Send counteroffer" })),
			roomAnswers(1),
			expectAll(all.role("button", { name: "Accept as seat A" })).toHaveCount(0),
		)

		tab(room, "C", expectAll(all.selector(".trade-controls button")).toHaveCount(0))

		tab(
			room,
			"B",
			click(role("button", { name: "Accept as seat B" })),
			roomAnswers(1),
			expect(
				text(
					"Seat B accepted seat A to seat B: give 2 ore; request 1 brick. Both payments transferred. Bank unchanged.",
				),
			).toExist(),
			expect(selector(`${panel("B")} dl`)).toHaveText(
				handText({ lumber: 3, wool: 3, grain: 3, brick: 2, ore: 5 }),
			),
		)

		tab(
			room,
			"A",
			expect(role("button", { name: "End turn" })).toExist(),
			expect(selector("#maritime-pair")).toExist(),
			expect(selector(`${panel("A")} dl`)).toHaveText(
				handText({ lumber: 3, wool: 3, grain: 3, brick: 4, ore: 1 }),
			),
		)
	})

	for (const [closer, label] of [
		["B", "Decline as seat B"],
		["A", "Cancel as seat A"],
	] as const)
		it(`explains an unaffordable request and lets ${closer === "B" ? "the responder decline" : "the proposer cancel"}`, () => {
			const game = purchaseGame()
			const room = fakeRoom(playing(game))

			tab(
				room,
				"A",
				click(role("button", { name: "Propose as seat A to seat B" })),
				focused("#trade-give-lumber"),
				typeInput(selector("#trade-give-brick"), "1"),
				typeInput(selector("#trade-receive-ore"), "19"),
				click(role("button", { name: "Send offer" })),
				roomAnswers(1),
			)

			tab(
				room,
				"B",
				expect(text(/cannot afford the requested cards/)).toExist(),
				expectAll(all.role("button", { name: "Accept as seat B" })).toHaveCount(0),
			)

			tab(room, closer, click(role("button", { name: label })), roomAnswers(1))

			tab(
				room,
				"A",
				expect(role("button", { name: "End turn" })).toExist(),
				expect(selector(`${panel("A")} dl`)).toHaveText(handText(handOf(game, "A"))),
			)
		})
})

const reveal = click(role("button", { name: "Reveal seat A development hand" }))

describe("online development cards", () => {
	it("keeps a bought card hidden until its own seat reveals it, and from every other tab", () => {
		const room = fakeRoom(playing(purchaseGame()))

		tab(
			room,
			"A",
			expect(text(/knight: /)).not.toExist(),
			click(role("button", { name: "Buy development card" })),
			roomAnswers(1),
			expect(text(/knight: /)).not.toExist(),
			reveal,
			expect(text("knight: 0 ready; 1 bought this turn")).toExist(),
			expect(role("button", { name: "Play knight" })).not.toExist(),
			click(role("button", { name: "Hide development hand" })),
			expect(text(/knight: /)).not.toExist(),
		)

		tab(
			room,
			"B",
			expect(text(/knight: /)).not.toExist(),
			expectAll(all.role("button", { name: /^Reveal seat/ })).toHaveCount(0),
		)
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

			tab(
				room,
				"A",
				reveal,
				click(role("button", { name: "Play knight" })),
				roomAnswersFocusing(1, "#placement-target"),
				expect(selector("#turn-status")).toHaveText(
					"Seat A played a Knight. Move the robber to a different hex.",
				),
				expectAll(all.role("button", { name: /^(Roll dice|End turn)$/ })).toHaveCount(0),
				change(selector("#placement-target"), move.target.hex),
				click(role("button", { name: "Move robber to hex" })),
				roomAnswersFocusing(2, beforeRoll ? "#roll" : "#maritime-pair"),
				expect(role("button", { name: beforeRoll ? "Roll dice" : "End turn" })).toExist(),
				...(beforeRoll
					? [expect(text(/Dice /)).not.toExist()]
					: [expect(text("Dice 1 + 1 = 2")).toExist()]),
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

			tab(
				room,
				"A",
				reveal,
				click(role("button", { name: `Choose ${card}` })),
				focused("#development-choice"),
				click(role("button", { name: "Cancel card choice" })),
				focused(`#development-open-play-${card}`),
				click(role("button", { name: `Choose ${card}` })),
				focused("#development-choice"),
				change(selector("#development-choice"), choice),
				click(role("button", { name: "Play selected card" })),
				roomAnswers(1),
				expect(role("button", { name: "Hide development hand" })).toExist(),
				expect(text(`${card}: 0 ready; 0 bought this turn`)).toExist(),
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

		tab(
			room,
			"A",
			reveal,
			click(role("button", { name: "Play road-building" })),
			roomAnswersFocusing(1, "#placement-target"),
			expect(role("combobox", { name: "Free road target" })).toExist(),
			expectAll(all.role("button", { name: /^(Roll dice|End turn)$/ })).toHaveCount(0),
			change(selector("#placement-target"), Array.getUnsafe(first.roads, 0).edge),
			click(role("button", { name: "Place free road" })),
			roomAnswersFocusing(2, "#placement-target"),
			expect(role("combobox", { name: "Free road target" })).toExist(),
			change(selector("#placement-target"), Array.getUnsafe(second.roads, 0).edge),
			click(role("button", { name: "Place free road" })),
			roomAnswersFocusing(3, "#roll"),
			expect(role("button", { name: "Roll dice" })).toExist(),
			expect(role("combobox", { name: "Free road target" })).not.toExist(),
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

		tab(
			fakeRoom(playing(game)),
			"A",
			reveal,
			click(role("button", { name: "Play road-building" })),
			roomAnswers(1),
			change(selector("#placement-target"), Array.getUnsafe(free.roads, 0).edge),
			click(role("button", { name: "Place free road" })),
			roomAnswersFocusing(2, "#maritime-pair"),
			expect(role("button", { name: "End turn" })).toExist(),
			expect(role("combobox", { name: "Free road target" })).not.toExist(),
		)

		tab(
			fakeRoom(playing(limitedRoadGame(15))),
			"A",
			reveal,
			expect(role("button", { name: "Play road-building" })).not.toExist(),
		)
	})

	it("offers year-of-plenty only the cards the bank holds, and no play from an empty bank", () => {
		tab(
			fakeRoom(playing(scarcePlentyGame(1))),
			"A",
			reveal,
			click(role("button", { name: "Choose year-of-plenty" })),
			focused("#development-choice"),
			expect(role("option", { name: "1 ore" })).toExist(),
			click(role("button", { name: "Play selected card" })),
			roomAnswers(1),
			expect(selector(`${panel("A")} dl`)).toHaveText(
				handText({ lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 }),
			),
			expect(role("button", { name: "Hide development hand" })).toExist(),
			expect(role("button", { name: "Choose year-of-plenty" })).not.toExist(),
		)

		tab(
			fakeRoom(playing(scarcePlentyGame(0))),
			"A",
			reveal,
			expect(text("year-of-plenty: 1 ready; 0 bought this turn")).toExist(),
			expect(role("button", { name: "Choose year-of-plenty" })).not.toExist(),
		)
	})

	it("wins on a bought hidden point and announces the exact totals to every seat", () => {
		const room = fakeRoom(playing(winningDevelopmentPurchase()))

		tab(
			room,
			"A",
			click(role("button", { name: "Buy development card" })),
			roomAnswersFocusing(1, "#turn-status"),
			expect(selector("#turn-status")).toHaveText(
				"Seat A wins with 10 points, including 2 hidden victory points. Game over.",
			),
			expect(role("button", { name: "Buy development card" })).not.toExist(),
			expect(role("button", { name: "End turn" })).not.toExist(),
		)

		tab(
			room,
			"B",
			expect(selector("#turn-status")).toHaveText(
				"Seat A wins with 10 points, including 2 hidden victory points. Game over.",
			),
		)
	})

	for (const card of ["knight", "road-building"] as const)
		it(`stops a winning ${card} before any further step`, () => {
			const { attempt } = winningRoadPurchase()

			// Abort the test when the fixture does not reach the required state.
			if (attempt.target.kind !== "road") throw new Error("Expected a road")

			tab(
				fakeRoom(playing(winningDevelopmentAction(card))),
				"A",
				reveal,
				click(role("button", { name: `Play ${card}` })),
				...(card === "road-building"
					? [
							roomAnswersFocusing(1, "#placement-target"),
							change(selector("#placement-target"), attempt.target.edge),
							click(role("button", { name: "Place free road" })),
							roomAnswersFocusing(2, "#turn-status"),
						]
					: [roomAnswersFocusing(1, "#turn-status")]),
				expect(selector("#turn-status")).toHaveText(
					"Seat A wins with 10 points, including 0 hidden victory points. Game over.",
				),
				expect(role("combobox", { name: "Free road target" })).not.toExist(),
				expect(role("combobox", { name: "Robber hex target" })).not.toExist(),
				expect(role("button", { name: "Roll dice" })).not.toExist(),
				noTargets,
			)
		})
})

const gameLog = selector('[aria-label="Game log"]')

/** Each watched seat's tab shows exactly `lines(seat)` in its game log. */
const logsRead = (
	room: FakeRoom,
	seats: ReadonlyArray<SeatId>,
	lines: (seat: SeatId) => ReadonlyArray<string>,
) => {
	for (const seat of seats)
		scene(
			{ update: room.update, view: onlineView },
			given(room.watched(seat).model),
			expect(gameLog).toHaveText(Array.join(lines(seat), "")),
		)
}

/** The selectors the room's pushed views focused in a watched seat's tab, in order. */
const pushedFocus = (room: FakeRoom, seat: SeatId) =>
	Array.map(room.watched(seat).commands ?? [], command => {
		assert(command.name).toBe(FocusOnline.name)

		return Schema.decodeUnknownSync(Schema.Struct({ selector: Schema.String }))(command.args)
			.selector
	})

const everySeat = ["A", "B", "C"] as const

/** `base` with three of every resource in each seat's hand. */
const stock = (base: GameState) =>
	Game.make({
		...base,
		seats: Array.map(base.seats, seat => ({
			...seat,
			hand: { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 },
		})),
	})

/** A's turn after rolling, with three of every resource in each seat's hand. */
const stockedGame = () => stock(purchaseGame())

describe("online focus on views the room pushes", () => {
	it("focuses the next discarder and then the roller's robber, and leaves a seat with nothing new alone", () => {
		const room = rollingRoom({ table: playing(discardGame()), dice: [], watching: everySeat })

		tab(
			room,
			"B",
			typeInput(selector("#discard-lumber"), "2"),
			typeInput(selector("#discard-wool"), "2"),
			typeInput(selector("#discard-grain"), "1"),
			click(role("button", { name: "Discard cards" })),
			roomAnswers(1),
		)

		assert(pushedFocus(room, "C")).toEqual(["#discard-brick"])
		assert(pushedFocus(room, "A")).toEqual([])

		tab(
			room,
			"C",
			typeInput(selector("#discard-lumber"), "2"),
			typeInput(selector("#discard-wool"), "2"),
			click(role("button", { name: "Discard cards" })),
			roomAnswers(1),
		)

		assert(pushedFocus(room, "A")).toEqual(["#placement-target"])
		assert(pushedFocus(room, "B")).toEqual([])
		assert(pushedFocus(room, "C")).toEqual(["#discard-brick"])
		logsRead(room, everySeat, () => ["Seat B discarded 5 cards.", "Seat C discarded 4 cards."])
	})

	it("focuses an offer's recipient, including an active seat whose controls the offer replaces, but not a third seat", () => {
		const room = rollingRoom({ table: playing(stockedGame()), dice: [], watching: everySeat })

		tab(
			room,
			"A",
			click(role("button", { name: "Propose as seat A to seat B" })),
			focused("#trade-give-lumber"),
			typeInput(selector("#trade-give-brick"), "1"),
			typeInput(selector("#trade-receive-ore"), "19"),
			click(role("button", { name: "Send offer" })),
			roomAnswers(1),
		)

		assert(pushedFocus(room, "B")).toEqual(["#trade-close-recipient"])
		assert(pushedFocus(room, "C")).toEqual([])

		tab(room, "B", click(role("button", { name: "Decline as seat B" })), roomAnswers(1))

		assert(pushedFocus(room, "A")).toEqual(["#maritime-pair"])
		assert(pushedFocus(room, "C")).toEqual([])

		tab(
			room,
			"C",
			click(role("button", { name: "Propose as seat C to seat A" })),
			focused("#trade-give-lumber"),
			typeInput(selector("#trade-give-brick"), "1"),
			typeInput(selector("#trade-receive-ore"), "1"),
			click(role("button", { name: "Send offer" })),
			roomAnswers(1),
		)

		assert(pushedFocus(room, "A")).toEqual(["#maritime-pair", "#trade-close-recipient"])
		assert(pushedFocus(room, "B")).toEqual(["#trade-close-recipient"])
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

		tab(
			room,
			"A",
			change(selector("#maritime-pair"), `${attempt.give}:${attempt.receive}`),
			click(role("button", { name: "Exchange cards" })),
			roomAnswers(1),
		)

		logsRead(room, everySeat, () => [
			`Seat A traded ${turn.rates[attempt.give]} ${attempt.give} for 1 ${attempt.receive}.`,
		])
	})

	it("logs a purchase in every tab without naming the card, and points only the buyer at its hand", () => {
		const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

		tab(room, "A", click(role("button", { name: "Buy development card" })), roomAnswers(1))

		logsRead(room, everySeat, seat => [
			seat === "A"
				? "Seat A bought a development card. Reveal your hand to inspect it."
				: "Seat A bought a development card.",
		])
	})

	for (const card of ["knight", "road-building"] as const)
		it(`names a played ${card} in every tab`, () => {
			const room = rollingRoom({
				table: playing(developmentGame({ card, beforeRoll: false })),
				dice: [],
				watching: everySeat,
			})

			tab(room, "A", reveal, click(role("button", { name: `Play ${card}` })), roomAnswers(1))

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

			tab(
				room,
				"A",
				reveal,
				click(role("button", { name: `Choose ${card}` })),
				focused("#development-choice"),
				change(
					selector("#development-choice"),
					attempt.kind === "play-monopoly" ? attempt.resource : "2 brick",
				),
				click(role("button", { name: "Play selected card" })),
				roomAnswers(1),
			)

			logsRead(room, everySeat, () => [`Seat A played ${card}.`])
		})

	for (const [closer, label, outcome] of [
		["B", "Decline as seat B", "declined"],
		["A", "Cancel as seat A", "cancelled"],
	] as const)
		it(`logs a ${outcome} offer by who closed it in every tab`, () => {
			const room = rollingRoom({ table: playing(purchaseGame()), dice: [], watching: everySeat })

			tab(
				room,
				"A",
				click(role("button", { name: "Propose as seat A to seat B" })),
				focused("#trade-give-lumber"),
				typeInput(selector("#trade-give-brick"), "1"),
				typeInput(selector("#trade-receive-ore"), "19"),
				click(role("button", { name: "Send offer" })),
				roomAnswers(1),
			)

			tab(room, closer, click(role("button", { name: label })), roomAnswers(1))

			logsRead(room, everySeat, () => [
				"Seat A offered seat B give 1 brick; request 19 ore.",
				`Seat ${closer} closed seat A to seat B: give 1 brick; request 19 ore. No cards moved.`,
			])
		})

	it("logs an accepted offer, distinct from a closed one, in every tab", () => {
		const room = rollingRoom({ table: playing(stockedGame()), dice: [], watching: everySeat })

		tab(
			room,
			"A",
			click(role("button", { name: "Propose as seat A to seat B" })),
			focused("#trade-give-lumber"),
			typeInput(selector("#trade-give-brick"), "1"),
			typeInput(selector("#trade-receive-ore"), "1"),
			click(role("button", { name: "Send offer" })),
			roomAnswers(1),
		)

		tab(room, "B", click(role("button", { name: "Accept as seat B" })), roomAnswers(1))

		logsRead(room, everySeat, () => [
			"Seat A offered seat B give 1 brick; request 1 ore.",
			"Seat B accepted seat A to seat B: give 1 brick; request 1 ore. Both payments transferred. Bank unchanged.",
		])
	})
})

/** `seat`'s token in the room's current game. */
const tokenOf = (room: FakeRoom, seat: SeatId) => {
	const table = room.table()

	// Draft scenes run in play.
	if (table.kind !== "playing") throw new Error("Expected play")

	return { generation: table.game.generation, revision: table.game.revision, seat }
}

/** The room's latest view for `seat` reaches that seat's tab. */
const pushed = (room: FakeRoom, seat: SeatId) =>
	Subscription.emit(Message.ReceivedFrame({ epoch: 1, message: room.frame(seat) }))

const noCards = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

const offer = (room: FakeRoom, from: SeatId, to: SeatId) =>
	room.act(from, {
		kind: "propose-trade",
		expected: tokenOf(room, from),
		to,
		terms: { give: { ...noCards, brick: 1 }, receive: { ...noCards, ore: 1 } },
	})

const turnStatus = selector("#turn-status")

/** A tab given `model` before the room moved on without it. */
const behind = (
	room: FakeRoom,
	model: OnlineModel,
	...steps: ReadonlyArray<SceneStep<OnlineModel, Message, never>>
) => scene({ update: room.update, view: onlineView }, given(model), ...steps)

const proposeTo = (seat: SeatId, to: SeatId) => [
	click(role("button", { name: `Propose as seat ${seat} to seat ${to}` })),
	focused("#trade-give-lumber"),
	typeInput(selector("#trade-give-brick"), "2"),
	typeInput(selector("#trade-receive-ore"), "1"),
]

describe("online drafts when another seat acts", () => {
	it("closes a third seat's trade draft, with its reason, when the active seat offers someone else", () => {
		const room = fakeRoom(playing(stockedGame()))
		const b = room.tab("B")
		offer(room, "A", "C")

		behind(
			room,
			b,
			...proposeTo("B", "A"),
			pushed(room, "B"),
			focused("#turn-status"),
			expect(selector("#trade-give-brick")).not.toExist(),
			expect(turnStatus).toHaveText(
				/Your trade offer to seat A closed because seat A offered seat C a trade, and no one else may propose while it is open\.$/,
			),
		)
	})

	it("keeps a third seat's typed offer and focus through the active seat's purchase, then sends it", () => {
		const room = fakeRoom(playing(stockedGame()))
		const b = room.tab("B")
		room.act("A", { kind: "buy-development", expected: tokenOf(room, "A") })

		behind(
			room,
			b,
			...proposeTo("B", "A"),
			pushed(room, "B"),
			Command.expectNone(),
			expect(selector("#trade-give-brick")).toHaveValue("2"),
			expect(selector("#trade-receive-ore")).toHaveValue("1"),
			expect(turnStatus).toHaveText("Seat A. Build, trade or end turn."),
			click(role("button", { name: "Send offer" })),
			roomAnswers(1),
			expect(text("Seat B offered seat A give 2 brick; request 1 ore.")).toExist(),
		)
	})

	it("closes the active seat's trade draft when an offer reaches it, and focuses that offer", () => {
		const room = fakeRoom(playing(stockedGame()))
		const a = room.tab("A")
		offer(room, "B", "A")

		behind(
			room,
			a,
			...proposeTo("A", "C"),
			pushed(room, "A"),
			focused("#trade-close-recipient"),
			expect(selector("#trade-give-brick")).not.toExist(),
			expect(role("button", { name: "Accept as seat A" })).toExist(),
			expect(turnStatus).toHaveText(
				/Your trade offer to seat C closed because seat B offered you a trade\.$/,
			),
		)
	})

	it("keeps the active seat's typed offer through its own purchase, then sends it", () => {
		const room = fakeRoom(playing(stockedGame()))

		tab(
			room,
			"A",
			...proposeTo("A", "C"),
			click(role("button", { name: "Buy development card" })),
			roomAnswers(1),
			expect(selector("#trade-give-brick")).toHaveValue("2"),
			expect(selector("#trade-receive-ore")).toHaveValue("1"),
			click(role("button", { name: "Send offer" })),
			roomAnswers(2),
			expect(text("Seat A offered seat C give 2 brick; request 1 ore.")).toExist(),
		)
	})

	it("closes a Monopoly choice when an offer reaches its seat, and focuses that offer", () => {
		const room = fakeRoom(playing(stock(developmentGame({ card: "monopoly", beforeRoll: false }))))
		const a = room.tab("A")
		offer(room, "B", "A")

		behind(
			room,
			a,
			reveal,
			click(role("button", { name: "Choose monopoly" })),
			focused("#development-choice"),
			change(selector("#development-choice"), "ore"),
			pushed(room, "A"),
			focused("#trade-close-recipient"),
			expect(selector("#development-choice")).not.toExist(),
			expect(turnStatus).toHaveText(
				/Your monopoly choice closed because seat B offered you a trade\.$/,
			),
		)
	})

	it("keeps a Monopoly choice through its seat's own purchase, then plays it", () => {
		const room = fakeRoom(playing(stock(developmentGame({ card: "monopoly", beforeRoll: false }))))

		tab(
			room,
			"A",
			reveal,
			click(role("button", { name: "Choose monopoly" })),
			focused("#development-choice"),
			change(selector("#development-choice"), "ore"),
			click(role("button", { name: "Buy development card" })),
			roomAnswers(1),
			expect(selector("#development-choice")).toHaveValue("ore"),
			click(role("button", { name: "Play selected card" })),
			roomAnswers(2),
			expect(text("Seat A played monopoly.")).toExist(),
		)
	})

	it("closes an offer the turn's end made stale, and focuses the roll once the room refuses it", () => {
		const room = fakeRoom(playing(stockedGame()))
		const b = room.tab("B")
		room.act("A", { kind: "end-turn", expected: tokenOf(room, "A") })

		behind(
			room,
			b,
			...proposeTo("B", "A"),
			click(role("button", { name: "Send offer" })),
			roomAnswersFocusing(1, "#roll"),
			expect(selector("#trade-give-brick")).not.toExist(),
			expect(turnStatus).toHaveText(
				"Seat B. Roll the dice.Your trade offer to seat A closed because seat A ended the turn.Another action reached the room first, so yours was not applied. Choose a current action.",
			),
		)
	})

	it("keeps a typed offer the room refused as stale, says so, and sends it again", () => {
		const room = fakeRoom(playing(stockedGame()))
		const b = room.tab("B")
		room.act("A", { kind: "buy-development", expected: tokenOf(room, "A") })

		behind(
			room,
			b,
			...proposeTo("B", "A"),
			click(role("button", { name: "Send offer" })),
			roomAnswersFocusing(1, "#turn-status"),
			expect(selector("#trade-give-brick")).toHaveValue("2"),
			expect(selector("#trade-receive-ore")).toHaveValue("1"),
			expect(turnStatus).toHaveText(
				"Seat A. Build, trade or end turn.Another action reached the room first, so yours was not applied. Your draft is kept; check it and send it again.",
			),
			click(role("button", { name: "Send offer" })),
			roomAnswers(2),
			expect(text("Seat B offered seat A give 2 brick; request 1 ore.")).toExist(),
		)
	})

	it("moves a recipient's focus to the status when the proposer cancels the offer it was answering", () => {
		const room = fakeRoom(playing(stockedGame()))
		offer(room, "A", "C")
		const c = room.tab("C")
		room.act("A", { kind: "close-trade", expected: tokenOf(room, "A") })

		behind(
			room,
			c,
			expect(role("button", { name: "Decline as seat C" })).toExist(),
			pushed(room, "C"),
			focused("#turn-status"),
			expect(role("button", { name: "Decline as seat C" })).not.toExist(),
			expect(turnStatus).toHaveText("Seat A. Build, trade or end turn."),
		)
	})

	it("closes a counteroffer draft, with its reason, when the proposer cancels", () => {
		const room = fakeRoom(playing(stockedGame()))
		offer(room, "A", "C")
		const c = room.tab("C")
		room.act("A", { kind: "close-trade", expected: tokenOf(room, "A") })

		behind(
			room,
			c,
			click(role("button", { name: "Counter as seat C" })),
			focused("#trade-give-lumber"),
			typeInput(selector("#trade-give-brick"), "2"),
			pushed(room, "C"),
			focused("#turn-status"),
			expect(selector("#trade-give-brick")).not.toExist(),
			expect(turnStatus).toHaveText(
				/Your counteroffer to seat A closed because seat A's offer to you closed\.$/,
			),
		)
	})

	it("leaves focus alone when another seat's action changes nothing this seat can act on", () => {
		const room = fakeRoom(playing(stockedGame()))
		const c = room.tab("C")
		room.act("A", { kind: "buy-development", expected: tokenOf(room, "A") })

		behind(
			room,
			c,
			pushed(room, "C"),
			Command.expectNone(),
			expect(turnStatus).toHaveText("Seat A. Build, trade or end turn."),
		)
	})
})
