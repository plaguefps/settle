import * as S from "effect/Schema"
import { PartialResourceHandSchema } from "@/shared/errors/game"
import { UserIdSchema } from "@/shared/errors/lobby"

export const RobberActionSchemas = [
	S.Struct({
		type: S.Literal("move_robber"),
		hexId: S.Int,
		stealFrom: S.optionalKey(UserIdSchema),
	}),
	S.Struct({ type: S.Literal("discard"), cards: PartialResourceHandSchema }),
] as const
