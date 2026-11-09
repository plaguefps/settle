import { click, expect, given, role, scene, text } from "foldkit/scene"
import { describe, it } from "vite-plus/test"
import { init, update } from "./main"
import { view } from "./view"

describe("board preview", () => {
	it("renders the complete board and gallery and operates the controls through their accessible names", () => {
		scene(
			{ update, view },
			given(init().model),
			expect(role("heading", { name: "Your island awaits." })).toExist(),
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
			expect(text("SEED 2026")).toExist(),
			click(role("checkbox", { name: "Show topology" })),
			expect(text("A fresh base board. Ready to explore.")).toExist(),
		)
	})
})
