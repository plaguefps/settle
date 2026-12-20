import { BuildAttempt, FreeRoadAttempt, MoveRobberAttempt, SetupAttempt } from "@settle/game-engine"
import { Schema } from "effect"

/** An attempt made by pressing a place on the board, with the token of the view it was drawn for. */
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
