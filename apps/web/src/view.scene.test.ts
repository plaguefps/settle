import { standardDeck } from "@settle/game-engine"
import { Game } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Array, Option, Record, Schema } from "effect"
import { Effect } from "effect"
import {
	type SceneSimulation,
	type as typeInput,
	change,
	selector,
	text,
	Command,
	find,
} from "foldkit/scene"
import { given, scene, expect, expectAll, all, role, click, CustomElement } from "foldkit/scene"
import { expect as assert, it } from "vite-plus/test"
import { purchaseGame } from "../test/game-fixture"
import { victoryGame, winningRoadPurchase } from "../test/victory-fixture"
import { BoardElement } from "./board"
import { BoardProjection } from "./board-renderer"
import { FocusPlacement, type Model, localView } from "./main"
import { init, update } from "./main"
import { Message } from "./message"
import { view } from "./view"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

it("renders placement, shared gallery and persistent renderer alert across restart", () => {
	scene(
		{ update, view },
		given(init(board).model),
		expect(role("heading", { name: "Initial placement" })).toExist(),
		expectAll(all.selector(".terrain-card svg")).toHaveCount(6),
		CustomElement.emit(BoardElement, "settle-board", "render-failed", { message: "Dead renderer" }),
		click(role("button", { name: "Restart setup" })),
		expect(role("alert")).toHaveText("Dead renderer"),
	)
})

it("selects and purchases a city through captured DOM controls", () => {
	const game = purchaseGame()
	const turn = localView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "actions") throw new Error("Expected actions")

	// Abort the fixture if its required build is unavailable.
	const city = Option.getOrThrow(
		Array.findFirst(turn.builds, attempt => attempt.target.kind === "city"),
	)

	// Abort the test when the fixture does not reach the required state.
	if (city.target.kind !== "city") throw new Error("Expected city")

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		change(selector("#build-kind"), "city"),
		change(selector("#placement-target"), city.target.vertex),
		click(role("button", { name: "Build city" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(text("Seat A bought city. Payment returned to bank.")).toExist(),
		click(role("button", { name: "End turn" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(role("button", { name: "Roll dice" })).toExist(),
		expect(text("Seat B. Roll the dice.")).toExist(),
	)
})

it("shows the acting seat's resources and only card counts for other seats, rotating on end turn", () => {
	const game = purchaseGame()

	const count = (seat: string) =>
		Array.reduce(
			// The fixture roster includes every queried seat.
			Record.values(Option.getOrThrow(Array.findFirst(game.seats, s => s.id === seat)).hand),
			0,
			(sum, cards) => sum + cards,
		)

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		expectAll(all.selector('[aria-label="Seat A (red)"] dd')).toHaveCount(5),
		expectAll(all.selector('[aria-label="Seat A (red)"] .hand-count')).toHaveCount(0),
		expect(selector('[aria-label="Seat B (blue)"] .hand-count')).toHaveText(
			`${count("B")} cards in hand`,
		),
		expectAll(all.selector('[aria-label="Seat B (blue)"] dd')).toHaveCount(0),
		expect(selector('[aria-label="Seat C (orange)"] .hand-count')).toHaveText(
			`${count("C")} cards in hand`,
		),
		click(role("button", { name: "End turn" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expectAll(all.selector('[aria-label="Seat B (blue)"] dd')).toHaveCount(5),
		expect(selector('[aria-label="Seat A (red)"] .hand-count')).toHaveText(
			`${count("A")} cards in hand`,
		),
	)
})

it("seven exposes restart and explanation without turn actions", () => {
	const game = Schema.decodeSync(Game)({
		...purchaseGame(),
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "moving-robber", cause: "seven" },
		},
	})

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		expect(text(/Move the robber to a different hex/)).toExist(),
		expectAll(all.role("button", { name: /^(Roll dice|Build piece|End turn)$/ })).toHaveCount(0),
		expect(role("button", { name: "Restart setup" })).toExist(),
	)
})

it("describes the projected live robber without changing the generated board", () => {
	const initial = purchaseGame()

	// Missing referenced board geometry must fail the test.
	const robber = Option.getOrThrow(
		Array.findFirst(initial.board.hexes, hex => hex.id !== initial.board.robber),
	).id

	const game = Game.make({ ...initial, robber })

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		expect(
			role("img", {
				name: `Generated base board, seed 2025. 19 terrain hexes, 18 number tokens, 9 ports. Robber on hex ${robber}.`,
			}),
		).toExist(),
		expect(text(`Robber on hex ${robber}.`)).toExist(),
	)
})

it("edits five token-owned discard fields and advances to the robber selector", () => {
	const base = purchaseGame()

	const game = Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "discarding", queue: { actor: "A", remaining: [] } },
		},
	})

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		expect(text("Seat C rolled seven. Seat A must discard.")).toExist(),
		typeInput(selector("#discard-brick"), "5"),
		typeInput(selector("#discard-lumber"), "5"),
		typeInput(selector("#discard-wool"), "2"),
		typeInput(selector("#discard-grain"), "0"),
		typeInput(selector("#discard-ore"), "0"),
		click(role("button", { name: "Discard cards" })),
		Command.expectExact(FocusPlacement({ selector: "#placement-target" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(text("Seat C rolled seven. Move the robber to a different hex.")).toExist(),
		expect(selector("#placement-target")).toExist(),
	)
})

it("selects a captured maritime exchange, clears it after payment, and ends turn", () => {
	const game = purchaseGame()
	const turn = localView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "actions") throw new Error("Expected actions")
	// Abort the test if the fixture has no required candidate.
	const attempt = Option.getOrThrow(Array.head(turn.maritime))

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		change(selector("#maritime-pair"), `${attempt.give}:${attempt.receive}`),
		expect(
			text(`Pay ${turn.rates[attempt.give]} ${attempt.give}. Receive 1 ${attempt.receive}.`),
		).toExist(),
		click(role("button", { name: "Exchange cards" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(
			text(`Seat A traded ${turn.rates[attempt.give]} ${attempt.give} for 1 ${attempt.receive}.`),
		).toExist(),
		expectAll(all.role("button", { name: "Exchange cards" })).toHaveCount(0),
		expect(selector("#maritime-pair")).toExist(),
		click(role("button", { name: "End turn" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(role("button", { name: "Roll dice" })).toExist(),
	)
})

it("offers, counters with reversed roles, accepts explicitly and restores ordinary controls", () => {
	const base = purchaseGame()

	const game = Game.make({
		...base,
		seats: Array.map(base.seats, seat => ({
			...seat,
			hand: { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 },
		})),
	})

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		click(role("button", { name: "Propose as seat B to seat A" })),
		Command.expectExact(FocusPlacement({ selector: "#trade-give-lumber" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		typeInput(selector("#trade-give-brick"), "1"),
		typeInput(selector("#trade-receive-ore"), "1"),
		click(role("button", { name: "Send offer" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expectAll(all.role("button", { name: "End turn" })).toHaveCount(0),
		expectAll(all.selector("#trade-give-brick")).toHaveCount(0),
		click(role("button", { name: "Counter as seat A" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		typeInput(selector("#trade-give-ore"), "2"),
		typeInput(selector("#trade-receive-brick"), "1"),
		click(role("button", { name: "Send counteroffer" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(role("button", { name: "Accept as seat B" })).toExist(),
		click(role("button", { name: "Accept as seat B" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(text(/Both payments transferred. Bank unchanged./)).toExist(),
		expect(role("button", { name: "End turn" })).toExist(),
		expect(selector("#maritime-pair")).toExist(),
	)
})

it("shows unaffordable acceptance and keeps decline and cancel usable", () => {
	for (const close of ["Decline as seat B", "Cancel as seat A"])
		scene(
			{ update, view },
			given({ ...init(board).model, session: { kind: "playing", game: purchaseGame() } }),
			click(role("button", { name: "Propose as seat A to seat B" })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			typeInput(selector("#trade-give-brick"), "1"),
			typeInput(selector("#trade-receive-ore"), "19"),
			click(role("button", { name: "Send offer" })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			expect(text(/cannot afford the requested cards/)).toExist(),
			expectAll(all.role("button", { name: "Accept as seat B" })).toHaveCount(0),
			click(role("button", { name: close })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			expect(role("button", { name: "End turn" })).toExist(),
		)
})

it("announces the terminal winner, keeps inspection and reset, and clears controls", () => {
	const game = victoryGame()
	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		expect(
			text("Seat A wins with 10 points, including 0 hidden victory points. Game over."),
		).toExist(),
		expectAll(
			all.role("button", {
				name: /^(Roll dice|End turn|Build road|Build settlement|Build city|Propose trade)$/,
			}),
		).toHaveCount(0),
		expect(role("button", { name: "Restart setup" })).toExist(),
		click(role("button", { name: "Restart setup" })),
		expect(role("heading", { name: "Initial placement" })).toExist(),
	)
})

it("a winning road purchase focuses the winner and removes controls and board targets", () => {
	const { game, attempt } = winningRoadPurchase()

	// Abort the test when the fixture does not reach the required state.
	if (attempt.target.kind !== "road") throw new Error("Expected a road")

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		expect(role("button", { name: "End turn" })).toExist(),
		change(selector("#placement-target"), attempt.target.edge),
		click(role("button", { name: "Build road" })),
		Command.expectExact(FocusPlacement({ selector: "#turn-status" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(
			text("Seat A wins with 10 points, including 0 hidden victory points. Game over."),
		).toExist(),
		expectAll(all.selector("#placement-target")).toHaveCount(0),
		expectAll(all.selector("#build-kind")).toHaveCount(0),
		expectAll(all.selector("#maritime-pair")).toHaveCount(0),
		expectAll(
			all.role("button", {
				name: /^(Roll dice|End turn|Build road|Build settlement|Build city|Propose as seat)/,
			}),
		).toHaveCount(0),
		(simulation: SceneSimulation<Model, Message>) => {
			// A missing board element must fail the scene assertion.
			const board = Option.getOrThrow(find(simulation.html, "settle-board"))
			const projection = Schema.decodeSync(BoardProjection)(board.data?.props?.projection)

			assert(projection.pieces.targets).toEqual([])

			return simulation
		},
	)
})
