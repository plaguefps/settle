import { Board, createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import { Runtime } from "foldkit"
import { registerBoardElement } from "./board-element"
import { Message, Model, init, update } from "./main"
import { view } from "./view"
import "./style.css"

registerBoardElement()

Runtime.run(
	Runtime.makeApplication({
		Model,
		Flags: Board,
		init,
		update,
		view,
		container: document.getElementById("root"),
		devTools: { Message },
	}),
	// Startup uses a fixed valid seed; board generation failure is a fatal initialization defect.
	{ flags: createBaseBoard({ seed: 2025 }).pipe(Effect.orDie) },
)
