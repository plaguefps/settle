import { createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import { Command, click, expect, given, role, scene, text } from "foldkit/scene"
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
