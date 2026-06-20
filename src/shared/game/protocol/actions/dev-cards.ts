import * as S from "effect/Schema"
import { ResourceSchema } from "@/shared/game/types"
import { DevCardIdSchema } from "@/shared/types/ids"

export const DevCardActionSchemas = [
	S.Struct({ type: S.Literal("buy_dev_card") }),
	S.Struct({ type: S.Literal("activate_knight"), cardId: DevCardIdSchema }),
	S.Struct({
		type: S.Literal("play_road_building"),
		cardId: DevCardIdSchema,
		edgeId: S.Int,
	}),
	S.Struct({ type: S.Literal("place_road_building"), edgeId: S.Int }),
	S.Struct({
		type: S.Literal("play_year_of_plenty"),
		cardId: DevCardIdSchema,
		resources: S.Tuple([ResourceSchema, ResourceSchema]),
	}),
	S.Struct({
		type: S.Literal("play_monopoly"),
		cardId: DevCardIdSchema,
		resource: ResourceSchema,
	}),
] as const
