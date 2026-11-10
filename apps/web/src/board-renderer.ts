import { Board } from "@settle/game-model"
import { Schema } from "effect"

export const BoardProjection = Schema.Struct({ board: Board, isTopologyVisible: Schema.Boolean })

export type BoardProjection = typeof BoardProjection.Type

export class BoardRenderError extends Schema.TaggedError<
	BoardRenderError,
	{ readonly brand: unique symbol }
>()("BoardRenderError", {
	message: Schema.String,
	cause: Schema.Unknown,
}) {}
