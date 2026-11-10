import type { Message } from "./main"
import type { Board } from "@settle/game-model"
import type { HtmlBuilder } from "foldkit/html"
import { Schema } from "effect"
import { CustomElement } from "foldkit"
import { BoardProjection } from "./board-renderer"

export const BoardElement = CustomElement.define({
	tag: "settle-board",
	properties: { projection: BoardProjection },
	events: { "render-failed": Schema.Struct({ message: Schema.String }) },
})

export const boardView = ({
	board,
	topology,
	h,
	onFailure,
}: {
	readonly board: Board
	readonly topology: boolean
	readonly h: HtmlBuilder<Message>
	readonly onFailure: (detail: { readonly message: string }) => Message
}) => {
	const element = BoardElement.withMessage(h)

	return element([
		element.Projection({ board, isTopologyVisible: topology }),
		element.OnRenderFailed(onFailure),
		h.Role("img"),
		h.AriaLabel(
			`Generated base board, seed ${board.seed}. 19 terrain hexes, 18 number tokens, 9 ports. Robber on desert.${topology ? " Topology shows 54 vertices and 72 edges." : ""}`,
		),
		h.Class("island"),
	])
}
