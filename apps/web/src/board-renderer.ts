import { Board } from "@settle/game-model"
import { Context, Effect, Schema } from "effect"

export const BoardProjection = Schema.Struct({ board: Board, isTopologyVisible: Schema.Boolean })

export type BoardProjection = typeof BoardProjection.Type

export class BoardRenderError extends Schema.TaggedError<
	BoardRenderError,
	{ readonly brand: unique symbol }
>()("BoardRenderError", {
	message: Schema.String,
	cause: Schema.Unknown,
}) {}

export class BoardRenderer extends Context.Service<
	BoardRenderer,
	{
		readonly present: (projection: BoardProjection) => Effect.Effect<void, BoardRenderError>
	}
>()("@settle/web/board-renderer/BoardRenderer") {}
