import * as S from "effect/Schema"
import { PieceSchema, RESOURCES, ResourceSchema } from "@/game/types"

export const PartialResourceHandSchema = S.Record(ResourceSchema, S.optionalKey(S.Int))

/** Action is illegal in the current game context. */
export class InvalidActionError extends S.TaggedErrorClass<InvalidActionError>()(
	"InvalidActionError",
	{
		action: S.String,
		phase: S.String,
		reason: S.String,
	},
) {
	override get message() {
		return `Invalid action: ${this.action}. ${this.reason}`
	}
}

/** Action requires a different {@link GamePhase}. */
export class WrongPhaseError extends S.TaggedErrorClass<WrongPhaseError>()("WrongPhaseError", {
	expected: S.String,
	actual: S.String,
}) {
	override get message() {
		return `Expected phase "${this.expected}", but game is in "${this.actual}"`
	}
}

/** Another player is the active turn holder. */
export class NotYourTurnError extends S.TaggedErrorClass<NotYourTurnError>()("NotYourTurnError", {
	playerId: S.String,
}) {
	override get message() {
		return "Not Your Turn."
	}
}

/** Player hand lacks resources for the attempted action. */
export class InsufficientResourcesError extends S.TaggedErrorClass<InsufficientResourcesError>()(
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
export class InsufficientPiecesError extends S.TaggedErrorClass<InsufficientPiecesError>()(
	"InsufficientPiecesError",
	{
		piece: PieceSchema,
	},
) {
	override get message() {
		return `You don't have any ${this.piece} pieces left.`
	}
}

/** Road, settlement, or city cannot be placed at the chosen location. */
export class InvalidPlacementError extends S.TaggedErrorClass<InvalidPlacementError>()(
	"InvalidPlacementError",
	{
		piece: PieceSchema,
		reason: S.String,
	},
) {
	override get message() {
		return `Cannot place ${this.piece} here: ${this.reason}.`
	}
}

/** Board generation failed validation or constraints. */
export class BoardGenerationError extends S.TaggedErrorClass<BoardGenerationError>()(
	"BoardGenerationError",
	{
		reason: S.String,
	},
) {}
