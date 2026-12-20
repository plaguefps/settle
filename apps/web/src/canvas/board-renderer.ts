import { PlayerView, SetupGeneration } from "@settle/game-engine"
import { HexId } from "@settle/game-model"
import { Schema } from "effect"

export const Pieces = Schema.Struct({
	robber: HexId,
	generation: SetupGeneration,
	roads: Schema.Array(PlayerView.fields.roads.value),
	buildings: Schema.Array(PlayerView.fields.buildings.value),
	seats: Schema.Array(
		Schema.Struct({
			id: PlayerView.fields.seats.value.fields.id,
			color: PlayerView.fields.seats.value.fields.color,
		}),
	),
})

export type Pieces = typeof Pieces.Type
