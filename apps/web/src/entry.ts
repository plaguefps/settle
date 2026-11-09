import { Board, createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import { Runtime } from "foldkit"
import { Message, Model, init, update } from "./main"
import { view } from "./view"
import "./style.css"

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
	{ flags: createBaseBoard({ seed: 2025 }).pipe(Effect.orDie) },
)
