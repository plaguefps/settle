import type { Message } from "../app/message"
import type { Board } from "@settle/game-model"
import { Html } from "@effect/ui/html"
import { cn } from "cn"
import { Schema } from "effect"
import { BoardAttempt, type Pieces } from "../canvas/board-renderer"
import { BoardProjection, BoardAnimations, BoardAnimationFinished } from "../canvas/board-renderer"

/** `<settle-board>`, registered by `registerBoardElement` at the entry point. */
export const BoardElement = Html.customElement({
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
	readonly h: Html.H<Message>
	readonly onFailure: (detail: { readonly message: string }) => Message
}) =>
	BoardElement(h)
		.projection({ board, pieces, isTopologyVisible: topology, animations })
		.on("render-failed", onFailure)
		.on("animation-finished", onAnimationFinished)
		.on("placement-attempted", onAttempt)
		.attr("role", "img")
		.attr(
			"aria-label",
			`Generated base board, seed ${board.seed}. 19 terrain hexes, 18 number tokens, 9 ports. Robber on hex ${pieces.robber}.${topology ? " Topology shows 54 vertices and 72 edges." : ""}`,
		)
		.class(cn("block aspect-board h-auto w-full drop-shadow-board"))
