import * as S from "effect/Schema"
import { PieceSchema, RESOURCES, ResourceSchema } from "@/shared/game/types"
import { UserIdSchema } from "@/shared/types/ids"

export const PartialResourceHandSchema = S.Record(ResourceSchema, S.optionalKey(S.Int))

/** Action is illegal in the current game context. */
export class InvalidActionError extends S.TaggedError<InvalidActionError>()("InvalidActionError", {
	action: S.String,
	phase: S.String,
	reason: S.String,
}) {
	override get message() {
		return `Invalid action: ${this.action}. ${this.reason}`
	}
}

/** Action requires a different {@link GamePhase}. */
export class WrongPhaseError extends S.TaggedError<WrongPhaseError>()("WrongPhaseError", {
	expected: S.String,
	actual: S.String,
}) {
	override get message() {
		return `Expected phase "${this.expected}", but game is in "${this.actual}"`
	}
}

/** Another player is the active turn holder. */
export class NotYourTurnError extends S.TaggedError<NotYourTurnError>()("NotYourTurnError", {
	playerId: UserIdSchema,
}) {
	override get message() {
		return "Not Your Turn."
	}
}

/** Player hand lacks resources for the attempted action. */
export class InsufficientResourcesError extends S.TaggedError<InsufficientResourcesError>()(
	"InsufficientResourcesError",
	{
		needed: S.Record(ResourceSchema, S.optionalKey(S.Int)),
		have: S.Record(ResourceSchema, S.Int),
	},
) {
	override get message() {
		const missing = RESOURCES.filter(r => this.have[r] < (this.needed[r] ?? 0)).map(
			r => `${this.needed[r] ?? 0} ${r} (have ${this.have[r]})`,
		)
		if (missing.length > 0) {
			return `Insufficient resources: need ${missing.join(", ")}`
		}

		return `Insufficient Resources`
	}
}

/** Player has no remaining physical pieces of the requested type. */
export class InsufficientPiecesError extends S.TaggedError<InsufficientPiecesError>()(
	"InsufficientPiecesError",
	{
		piece: PieceSchema,
	},
) {
	override get message() {
		return `You don't have any ${this.piece} pieces left.`
	}
}

/** Board generation failed validation or constraints. */
export class BoardGenerationError extends S.TaggedError<BoardGenerationError>()(
	"BoardGenerationError",
	{
		reason: S.String,
	},
) {
	override get message() {
		return `Board generation failed: ${this.reason}`
	}
}
