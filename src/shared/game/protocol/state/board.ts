import type { Types } from "effect"
import * as S from "effect/Schema"
import { PortTypeSchema, ResourceSchema, TerrainSchema } from "@/shared/game/types"

/** Count of each resource in a hand or bank stock. */
export const ResourceHandSchema = S.Record(ResourceSchema, S.Int)

/** Static board layout (terrain, ports, robber). */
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
/** Wire and UI board layout (read-only). */
export type ReadonlyBoardSnapshot = typeof BoardSnapshotSchema.Type

/** Authoritative board layout stored on {@link GameState}. */
export type BoardSnapshot = Types.DeepMutable<typeof BoardSnapshotSchema.Type>
