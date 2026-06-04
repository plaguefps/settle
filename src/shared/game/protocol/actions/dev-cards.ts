import * as S from "effect/Schema"
import { ResourceSchema } from "@/shared/game/types"

export const DevCardActionSchemas = [
	S.Struct({ type: S.Literal("buy_dev_card") }),
	S.Struct({ type: S.Literal("activate_knight"), cardId: S.String }),
	S.Struct({
		type: S.Literal("play_road_building"),
		cardId: S.String,
		edgeId: S.Int,
	}),
	S.Struct({ type: S.Literal("place_road_building"), edgeId: S.Int }),
	S.Struct({
		type: S.Literal("play_year_of_plenty"),
		cardId: S.String,
		resources: S.Tuple([ResourceSchema, ResourceSchema]),
	}),
	S.Struct({
		type: S.Literal("play_monopoly"),
		cardId: S.String,
		resource: ResourceSchema,
	}),
] as const
