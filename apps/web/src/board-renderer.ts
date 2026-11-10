import { SetupView } from "@settle/game-engine"
import { Board, HexId } from "@settle/game-model"
import { Schema } from "effect"

export const AnimationId = Schema.String.pipe(Schema.brand("BoardAnimationId"))

export type AnimationId = typeof AnimationId.Type

export const BoardAnimation = Schema.Struct({
	id: AnimationId,
	kind: Schema.Literal("HighlightTiles"),
	hexes: Schema.Array(HexId),
})

export type BoardAnimation = typeof BoardAnimation.Type

export const BoardAnimations = Schema.Struct({
	generation: Schema.Int,
	requests: Schema.Array(BoardAnimation),
})

export type BoardAnimations = typeof BoardAnimations.Type

export const BoardAnimationFinished = Schema.Struct({ generation: Schema.Int, id: AnimationId })

export type BoardAnimationFinished = typeof BoardAnimationFinished.Type

export const BoardProjection = Schema.Struct({
	board: Board,
	setup: SetupView,
	isTopologyVisible: Schema.Boolean,
	animations: BoardAnimations,
})

export type BoardProjection = typeof BoardProjection.Type

export class BoardRenderError extends Schema.TaggedError<
	BoardRenderError,
	{ readonly brand: unique symbol }
>()("BoardRenderError", {
	message: Schema.String,
	cause: Schema.Unknown,
}) {}
