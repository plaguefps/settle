import { attemptPlacement, createSetup, projectSetup } from "@settle/game-engine"
import { Resource, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option } from "effect"
import {
	Command,
	CustomElement,
	all,
	click,
	change,
	selector,
	nth,
	within,
	expect,
	expectAll,
	given,
	role,
	scene,
	text,
} from "foldkit/scene"
import { describe, it } from "vite-plus/test"
import { BoardElement } from "./board"
import { AnimationId } from "./board-renderer"
import { FocusPlacement, GenerateBoard, Message, init, update } from "./main"
import { placementChoices } from "./setup-view"
import { view } from "./view"

const boards = await Effect.runPromise(
	Effect.all({
		initial: createBaseBoard({ seed: 2025 }),
		next: createBaseBoard({ seed: 2026 }),
	}),
)

describe("board preview", () => {
	it("renders the board adapter and shared vector gallery artwork", () => {
		scene(
			{ update, view },
			given(init(boards.initial).model),
			expectAll(all.selector("settle-board.island")).toHaveCount(1),
			expectAll(all.selector(".island svg")).toBeEmpty(),
			expectAll(all.selector(".terrain-card svg")).toHaveCount(6),
			expectAll(all.selector(".terrain-card [data-layer='scenery']")).toHaveCount(6),
			expectAll(all.selector("image")).toBeEmpty(),
			expectAll(all.selector(".terrain-card img")).toBeEmpty(),
		)
	})

	it("reports renderer failures through the typed element event", () => {
		scene(
			{ update, view },
			given(init(boards.initial).model),
			CustomElement.emit(BoardElement, "settle-board", "render-failed", {
				message: "The board could not be rendered.",
			}),
			expect(role("alert")).toHaveText("The board could not be rendered."),
			expect(text("Seed 2025")).toExist(),
		)
	})

	it("acknowledges only the matching generation through the typed element event", () => {
		const requests = [
			{ id: AnimationId.make("a"), kind: "HighlightTiles" as const, hexes: [] },
			{ id: AnimationId.make("b"), kind: "HighlightTiles" as const, hexes: [] },
		]

		scene(
			{
				update,
				view: (model, h) =>
					h.div(
						[],
						[
							view(model, h).body,
							h.p([], [model.animationRequests.length.toString() + " pending"]),
						],
					),
			},
			given({
				...init(boards.initial).model,
				setup: { ...init(boards.initial).model.setup, generation: 1 },
				animationRequests: requests,
			}),
			CustomElement.emit(BoardElement, "settle-board", "animation-finished", {
				generation: 0,
				id: AnimationId.make("a"),
			}),
			expect(text("2 pending")).toExist(),
			CustomElement.emit(BoardElement, "settle-board", "animation-finished", {
				generation: 1,
				id: AnimationId.make("a"),
			}),
			expect(text("1 pending")).toExist(),
			click(role("button", { name: "New board" })),
			Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.initial })),
			expect(text("0 pending")).toExist(),
		)
	})

	it("renders the complete board and gallery and operates the controls through their accessible names", () => {
		scene(
			{ update, view },
			given(init(boards.initial).model),
			expect(role("heading", { name: "Initial placement" })).toExist(),
			expect(
				role("img", {
					name: "Generated base board, seed 2025. 19 terrain hexes, 18 number tokens, 9 ports. Robber on desert.",
				}),
			).toExist(),
			expect(role("img", { name: "White city" })).toExist(),
			expect(role("img", { name: "Forest terrain tile" })).toExist(),
			click(role("checkbox", { name: "Show topology" })),
			expect(text("54 shared vertices · 72 shared edges")).toExist(),
			click(role("button", { name: "New board" })),
			Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.next })),
			expect(text("Seed 2026")).toExist(),
			click(role("checkbox", { name: "Show topology" })),
			expect(text("Robber starts on the desert.")).toExist(),
		)
	})
})

for (const seatCount of [3, 4] as const) {
	it(`finishes ${seatCount} seats through labeled DOM controls with exact supplies and resources`, () => {
		const setups = Array.scan(
			Array.range(1, seatCount * 4),
			createSetup({ board: boards.initial, seatCount, generation: 0 }),
			setup => {
				const choice = Option.getOrThrow(
					Array.head(placementChoices({ board: setup.board, setup: projectSetup(setup) })),
				)

				const result = attemptPlacement({ setup, attempt: choice.attempt })

				if (result.kind === "rejected") throw new Error(result.reason.kind)

				return result.setup
			},
		)

		scene(
			{ update, view },
			given({ ...init(boards.initial).model, setup: setups[0]! }),
			...Array.flatMap(Array.dropRight(setups, 1), setup => {
				const choice = Option.getOrThrow(
					Array.head(placementChoices({ board: setup.board, setup: projectSetup(setup) })),
				)

				const result = attemptPlacement({ setup, attempt: choice.attempt })

				if (result.kind === "rejected") throw new Error(result.reason.kind)

				const projected = projectSetup(result.setup)

				return [
					change(selector("#placement-target"), choice.id),
					expect(role("option", { name: choice.label })).toExist(),
					click(role("button", { name: `Place ${choice.attempt.placement.kind}` })),
					Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
					...Array.flatMap(projected.seats, (seat, index) => [
						expect(nth(all.selector(".seat-summary .supply"), index)).toHaveText(
							`Supply remaining: ${seat.supply.settlements} settlements, ${seat.supply.roads} roads, 4 cities.`,
						),
						...Array.map(Resource.literals, (resource, resourceIndex) =>
							expect(
								within(
									nth(all.selector(".seat-summary"), index),
									nth(all.selector("dd"), resourceIndex),
								),
							).toHaveText(String(seat.hand[resource])),
						),
					]),
				]
			}),
			expect(text("Setup complete. This demo stops after initial placement.")).toExist(),
			expectAll(all.selector("#placement-target")).toBeEmpty(),
			expectAll(all.role("button", { name: /^(Roll|Build|Trade|End turn|Place)/ })).toBeEmpty(),
			click(role("button", { name: "Restart setup" })),
			expect(text("Seat A (red), round 1 of 2. Place a settlement at a marked vertex.")).toExist(),
			expectAll(all.selector(".seat-summary")).toHaveCount(seatCount),
			expect(text("Seed 2025")).toExist(),
		)
	})
}

it("changes seat count on the same board and keeps count when generating a new board", () => {
	scene(
		{ update, view },
		given(init(boards.initial).model),
		change(selector("#seat-count"), "4"),
		expect(role("heading", { name: "Seat D (white)" })).toExist(),
		expect(text("Seed 2025")).toExist(),
		click(role("button", { name: "New board" })),
		Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.next })),
		expect(text("Seed 2026")).toExist(),
		expect(role("heading", { name: "Seat D (white)" })).toExist(),
	)
})

it("hides a queued stale selection and explains rejected input without changing ownership", () => {
	const attempt = Option.getOrThrow(
		Array.head(
			placementChoices({
				board: boards.initial,
				setup: projectSetup(init(boards.initial).model.setup),
			}),
		),
	).attempt

	scene(
		{ update, view },
		given({
			...init(boards.initial).model,
			setup: createSetup({ board: boards.initial, seatCount: 3, generation: 1 }),
			selectedAttempt: Option.some(attempt),
		}),
		expect(role("button", { name: "Place settlement", disabled: true })).toExist(),
		CustomElement.emit(BoardElement, "settle-board", "placement-attempted", attempt),
		expect(text(/The board has moved on. Choose a target for the current placement./)).toExist(),
		expectAll(all.text("Settlements: none. Roads: none.")).toHaveCount(3),
	)
})
