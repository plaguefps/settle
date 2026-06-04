import * as S from "effect/Schema"

export const TurnActionSchemas = [
	S.Struct({ type: S.Literal("roll_dice") }),
	S.Struct({ type: S.Literal("end_turn") }),
] as const
