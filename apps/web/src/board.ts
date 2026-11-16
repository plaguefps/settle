import type { Message } from "./message"
import type { Board } from "@settle/game-model"
import type { HtmlBuilder } from "foldkit/html"
import { Schema } from "effect"
import { CustomElement } from "foldkit"
import { BoardAttempt, type Pieces } from "./board-renderer"
import { BoardProjection, BoardAnimations, BoardAnimationFinished } from "./board-renderer"

export const BoardElement = CustomElement.define({
	tag: "settle-board",
	properties: { projection: BoardProjection },
	events: {
		"render-failed": Schema.Struct({ message: Schema.String }),
		"animation-finished": BoardAnimationFinished,
		"placement-attempted": BoardAttempt,
	},
})

export const boardView = ({
	board,
	pieces,
	onAttempt,
	topology,
	animations,
	onAnimationFinished,
	h,
	onFailure,
}: {
	readonly pieces: Pieces
	readonly onAttempt: (attempt: BoardAttempt) => Message
	readonly board: Board
	readonly topology: boolean
	readonly animations: BoardAnimations
	readonly onAnimationFinished: (detail: BoardAnimationFinished) => Message
	readonly h: HtmlBuilder<Message>
	readonly onFailure: (detail: { readonly message: string }) => Message
}) => {
	const element = BoardElement.withMessage(h)

	return element([
		element.Projection({ board, pieces, isTopologyVisible: topology, animations }),
		element.OnRenderFailed(onFailure),
		element.OnAnimationFinished(onAnimationFinished),
		element.OnPlacementAttempted(onAttempt),
		h.Role("img"),
		h.AriaLabel(
			`Generated base board, seed ${board.seed}. 19 terrain hexes, 18 number tokens, 9 ports. Robber on hex ${pieces.robber}.${topology ? " Topology shows 54 vertices and 72 edges." : ""}`,
		),
		h.Class("island"),
	])
}
