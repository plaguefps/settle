import type { Message } from "./main"
import type { Board } from "@settle/game-model"
import type { HtmlBuilder } from "foldkit/html"
import { SetupAttempt, type SetupView } from "@settle/game-engine"
import { Schema } from "effect"
import { CustomElement } from "foldkit"
import { BoardProjection, BoardAnimations, BoardAnimationFinished } from "./board-renderer"

export const BoardElement = CustomElement.define({
	tag: "settle-board",
	properties: { projection: BoardProjection },
	events: {
		"render-failed": Schema.Struct({ message: Schema.String }),
		"animation-finished": BoardAnimationFinished,
		"placement-attempted": SetupAttempt,
	},
})

export const boardView = ({
	board,
	setup,
	onAttempt,
	topology,
	animations,
	onAnimationFinished,
	h,
	onFailure,
}: {
	readonly setup: SetupView
	readonly onAttempt: (attempt: SetupAttempt) => Message
	readonly board: Board
	readonly topology: boolean
	readonly animations: BoardAnimations
	readonly onAnimationFinished: (detail: BoardAnimationFinished) => Message
	readonly h: HtmlBuilder<Message>
	readonly onFailure: (detail: { readonly message: string }) => Message
}) => {
	const element = BoardElement.withMessage(h)

	return element([
		element.Projection({ board, setup, isTopologyVisible: topology, animations }),
		element.OnRenderFailed(onFailure),
		element.OnAnimationFinished(onAnimationFinished),
		element.OnPlacementAttempted(onAttempt),
		h.Role("img"),
		h.AriaLabel(
			`Generated base board, seed ${board.seed}. 19 terrain hexes, 18 number tokens, 9 ports. Robber on desert.${topology ? " Topology shows 54 vertices and 72 edges." : ""}`,
		),
		h.Class("island"),
	])
}
