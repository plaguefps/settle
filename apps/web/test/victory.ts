import { Board, createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import { Runtime } from "foldkit"
import { registerBoardElement } from "../src/board-element"
import { FocusPlacement, Model, init, update } from "../src/main"
import { Message } from "../src/message"
import { view } from "../src/view"
import { victoryGame } from "./victory-fixture"
import "../src/style.css"

const terminalInit: Runtime.ApplicationInit<Model, Message, Board> = board => ({
	model: { ...init(board).model, session: { kind: "playing", game: victoryGame() } },
	commands: [FocusPlacement({ selector: "#turn-status" })],
})

registerBoardElement()

Runtime.run(
	Runtime.makeApplication({
		Model,
		Flags: Board,
		init: terminalInit,
		update,
		view,
		container: document.getElementById("root"),
	}),
	{ flags: createBaseBoard({ seed: 2025 }).pipe(Effect.orDie) },
)
