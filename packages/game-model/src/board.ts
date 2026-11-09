import { Array, Effect, Schema } from "effect"
import { Board, Rotation, Seed } from "./schema"
import { createSeaFrames } from "./sea-frames"
import { createFaces } from "./setup"
import { createTopology } from "./topology"

const topology = createTopology()

const Input = Schema.Struct({ seed: Seed, rotation: Schema.optionalKey(Rotation) })

export const createBaseBoard = (input: {
	readonly seed: number
	readonly rotation?: Rotation
}): Board => {
	const { seed, rotation } = Effect.runSync(Schema.decodeEffect(Input)(input))
	const setup = createFaces({ seed, rotation })

	return {
		version: "base-2025-v1",
		seed,
		rotation: setup.rotation,
		...topology,
		...createSeaFrames({ seed, coast: topology.coast }),
		hexes: Array.map(topology.hexes, hex => ({ ...hex, face: setup.faceAt(hex.axial) })),
		robber: setup.robber,
	}
}
