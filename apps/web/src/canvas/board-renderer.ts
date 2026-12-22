import { PlayerView, SetupGeneration } from "@settle/game-engine"
import { HexId } from "@settle/game-model"
import { Schema } from "effect"

type PlacedBuilding = Pick<Pieces["buildings"][number], "vertex" | "kind">

/** Names a building by its place and kind, so a city is another piece than the settlement it replaces. */
export const buildingKey = ({ vertex, kind }: PlacedBuilding) => `${vertex}:${kind}`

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
