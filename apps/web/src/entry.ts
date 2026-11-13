import { Board, createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import { Runtime } from "foldkit"
import {
	AppModel,
	initApp,
	managedResources,
	subscriptions,
	updateApp,
	viewApp,
} from "./application"
import { registerBoardElement } from "./board-element"
import { Message } from "./main"
import "./style.css"

registerBoardElement()

Runtime.run(
	Runtime.makeApplication({
		Model: AppModel,
		Flags: Board,
		init: initApp,
		update: updateApp,
		view: viewApp,
		routing: {
			onUrlRequest: request => Message.RequestedUrl({ request }),
			onUrlChange: url => Message.ChangedUrl({ url }),
		},
		managedResources,
		subscriptions,
		container: document.getElementById("root"),
		devTools: { Message },
	}),
	// Startup uses a fixed valid seed; board generation failure is a fatal initialization defect.
	{ flags: createBaseBoard({ seed: 2025 }).pipe(Effect.orDie) },
)
