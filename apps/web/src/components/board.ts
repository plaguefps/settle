import type { Message } from "../app/message"
import type { Board } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import {
	BoardAnimationFinished,
	BoardAnimations,
	BoardProjection,
	type Pieces,
} from "../canvas/board-renderer"
import { cn } from "../cn"

/** `<settle-board>`, registered by `registerBoardElement` at the entry point. */
export const BoardElement = Html.customElement({
	tag: "settle-board",
	properties: { projection: BoardProjection },
	events: {
		"render-failed": Schema.Struct({ message: Schema.String }),
		"animation-finished": BoardAnimationFinished,
	},
})

/** A hex as a player names it, such as `forest 8`. */
export const hexName = ({ face }: Board["hexes"][number]) =>
	face.terrain === "desert" ? "desert" : `${face.terrain} ${face.number}`

export const boardView = ({
	board,
	pieces,
	animations,
	onAnimationFinished,
	h,
	onFailure,
}: {
	readonly pieces: Pieces
	readonly board: Board
	readonly animations: BoardAnimations
	readonly onAnimationFinished: (detail: BoardAnimationFinished) => Message
	readonly h: Html.H<Message>
	readonly onFailure: (detail: { readonly message: string }) => Message
}) =>
	BoardElement(h)
		.projection({ board, pieces, animations })
		.on("render-failed", onFailure)
		.on("animation-finished", onAnimationFinished)
		.attr("role", "img")
		.attr(
			"aria-label",
			Option.match(
				Array.findFirst(board.hexes, hex => hex.id === pieces.robber),
				{ onNone: () => "Board.", onSome: hex => `Board. The robber is on ${hexName(hex)}.` },
			),
		)
		.class(cn("block aspect-board h-auto w-full min-w-0 drop-shadow-board"))
