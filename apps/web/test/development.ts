import { DevelopmentCard } from "@settle/game-engine"
import { Board, createBaseBoard } from "@settle/game-model"
import { Effect } from "effect"
import { Schema } from "effect"
import { Runtime } from "foldkit"
import { registerBoardElement } from "../src/board-element"
import { FocusPlacement, Model, init, update } from "../src/main"
import { Message } from "../src/message"
import { view } from "../src/view"
import {
	developmentGame,
	winningDevelopmentPurchase,
	winningDevelopmentAction,
	scarcePlentyGame,
	limitedRoadGame,
} from "./development-fixture"

const params = new URLSearchParams(location.search)

const fixture = () =>
	params.get("card") === "last-road"
		? limitedRoadGame(14)
		: params.get("card") === "no-roads"
			? limitedRoadGame(15)
			: params.get("card") === "scarce-plenty"
				? scarcePlentyGame(1)
				: params.get("card") === "empty-plenty"
					? scarcePlentyGame(0)
					: params.get("card") === "winning-knight"
						? winningDevelopmentAction("knight")
						: params.get("card") === "winning-road"
							? winningDevelopmentAction("road-building")
							: params.get("card") === "winning-vp"
								? winningDevelopmentPurchase()
								: developmentGame({
										card: Schema.decodeUnknownSync(DevelopmentCard)(
											params.get("card") ?? "road-building",
										),
										beforeRoll: params.get("timing") !== "after",
									})

import "../src/style.css"

const developmentInit: Runtime.ApplicationInit<Model, Message, Board> = board => ({
	model: { ...init(board).model, session: { kind: "playing", game: fixture() } },
	commands: [FocusPlacement({ selector: "#turn-status" })],
})

registerBoardElement()

Runtime.run(
	Runtime.makeApplication({
		Model,
		Flags: Board,
		init: developmentInit,
		update,
		view,
		container: document.getElementById("root"),
	}),
	{ flags: createBaseBoard({ seed: 2025 }).pipe(Effect.orDie) },
)
