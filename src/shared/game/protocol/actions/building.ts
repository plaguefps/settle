import * as S from "effect/Schema"

export const BuildingActionSchemas = [
	S.Struct({ type: S.Literal("build_road"), edgeId: S.Int }),
	S.Struct({ type: S.Literal("build_settlement"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("build_city"), intersectionId: S.Int }),
] as const
