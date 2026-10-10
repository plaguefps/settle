import type { Types } from "effect"
import * as S from "effect/Schema"
import { PortTypeSchema, ResourceSchema, TerrainSchema } from "@/shared/game/types"

export const ResourceHandSchema = S.Record(ResourceSchema, S.Int)

export const BoardSnapshotSchema = S.Struct({
	hexes: S.Array(
		S.Struct({
			terrain: TerrainSchema,
			number: S.NullOr(S.Int),
		}),
	),
	ports: S.Array(
		S.Struct({
			type: PortTypeSchema,
			resource: S.NullOr(ResourceSchema),
			intersectionIds: S.Tuple([S.Int, S.Int]),
		}),
	),
	robberHexId: S.Int,
})
export type ReadonlyBoardSnapshot = typeof BoardSnapshotSchema.Type

export type BoardSnapshot = Types.DeepMutable<typeof BoardSnapshotSchema.Type>
