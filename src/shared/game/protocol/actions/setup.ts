import * as S from "effect/Schema"

export const SetupActionSchemas = [
	S.Struct({ type: S.Literal("setup_build_settlement"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("setup_build_road"), edgeId: S.Int }),
] as const
