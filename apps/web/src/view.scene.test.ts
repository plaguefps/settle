import { Game, projectGame } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { Effect } from "effect"
import { change, selector, text, Command } from "foldkit/scene"
import { given, scene, expect, expectAll, all, role, click, CustomElement } from "foldkit/scene"
import { it } from "vite-plus/test"
import { purchaseGame } from "../test/game-fixture"
import { BoardElement } from "./board"
import { FocusPlacement, Message } from "./main"
import { init, update } from "./main"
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
	const turn = projectGame({ game }).turn

	if (turn.kind !== "actions") throw new Error("Expected actions")

	const city = Option.getOrThrow(
		Array.findFirst(turn.builds, attempt => attempt.target.kind === "city"),
	)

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

it("seven exposes restart and explanation without turn actions", () => {
	const game = Schema.decodeSync(Game)({
		...purchaseGame(),
		phase: { kind: "seven-paused", seat: "A", dice: [3, 4] },
	})

	scene(
		{ update, view },
		given({ ...init(board).model, session: { kind: "playing", game } }),
		expect(text(/Discard and robber resolution arrive/)).toExist(),
		expectAll(all.role("button", { name: /^(Roll dice|Build piece|End turn)$/ })).toHaveCount(0),
		expect(role("button", { name: "Restart setup" })).toExist(),
	)
})

it("describes the projected live robber without changing the generated board", () => {
	const initial = purchaseGame()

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
