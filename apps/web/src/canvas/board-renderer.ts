import {
	SetupAttempt,
	FreeRoadAttempt,
	MoveRobberAttempt,
	BuildAttempt,
	PlayerView,
	SetupGeneration,
} from "@settle/game-engine"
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

export const BoardAttempt = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("free-road"), attempt: FreeRoadAttempt }),
	Schema.Struct({ kind: Schema.Literal("robber"), attempt: MoveRobberAttempt }),
	Schema.Struct({ kind: Schema.Literal("setup"), attempt: SetupAttempt }),
	Schema.Struct({ kind: Schema.Literal("build"), attempt: BuildAttempt }),
])

export type BoardAttempt = typeof BoardAttempt.Type

export const targetOf = (attempt: BoardAttempt) =>
	attempt.kind === "setup"
		? attempt.attempt.placement
		: attempt.kind === "free-road"
			? { kind: "road" as const, edge: attempt.attempt.edge }
			: attempt.attempt.target

export const targetId = (attempt: BoardAttempt) => {
	const target = targetOf(attempt)

	return target.kind === "road" ? target.edge : target.kind === "hex" ? target.hex : target.vertex
}

export const Pieces = Schema.Struct({
	robber: HexId,
	generation: SetupGeneration,
	roads: Schema.Array(PlayerView.fields.roads.value),
	buildings: Schema.Array(PlayerView.fields.buildings.value),
	seats: Schema.Array(
		Schema.Struct({
			id: PlayerView.fields.seats.value.fields.id,
			color: PlayerView.fields.seats.value.fields.color,
		}),
	),
	targets: Schema.Array(BoardAttempt),
})

export type Pieces = typeof Pieces.Type

export const BoardProjection = Schema.Struct({
	board: Board,
	pieces: Pieces,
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
