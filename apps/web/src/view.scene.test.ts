import { createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import { Command, all, click, expect, expectAll, given, role, scene, text } from "foldkit/scene"
import { describe, it } from "vite-plus/test"
import { GenerateBoard, Message, init, update } from "./main"
import { view } from "./view"

const boards = await Effect.runPromise(
	Effect.all({
		initial: createBaseBoard({ seed: 2025 }),
		next: createBaseBoard({ seed: 2026 }),
	}),
)

describe("board preview", () => {
	it("renders vector terrain in every hex and gallery card without raster images", () => {
		scene(
			{ update, view },
			given(init(boards.initial).model),
			expectAll(all.selector(".island [data-terrain]")).toHaveCount(19),
			expectAll(all.selector(".terrain-card svg")).toHaveCount(6),
			expectAll(all.selector(".terrain-card [data-layer='scenery']")).toHaveCount(6),
			expectAll(all.selector(".island [data-number-token]")).toHaveCount(18),
			expectAll(all.selector(".island [data-port]")).toHaveCount(9),
			expectAll(all.selector("image")).toBeEmpty(),
			expectAll(all.selector(".terrain-card img")).toBeEmpty(),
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
