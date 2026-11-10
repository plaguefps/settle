import { createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import {
	Command,
	CustomElement,
	all,
	click,
	expect,
	expectAll,
	given,
	role,
	scene,
	text,
} from "foldkit/scene"
import { describe, it } from "vite-plus/test"
import { BoardElement } from "./board"
import { GenerateBoard, Message, init, update } from "./main"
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

	it("renders the complete board and gallery and operates the controls through their accessible names", () => {
		scene(
			{ update, view },
			given(init(boards.initial).model),
			expect(role("heading", { name: "Board preview" })).toExist(),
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
