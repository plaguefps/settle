import { Effect, HashMap, Schema } from "effect"
import { Board, Rotation, Seed } from "./schema"
import { createSeaFrames } from "./sea-frames"
import { createFaces } from "./setup"
import { baseTopology } from "./topology"

const Input = Schema.Struct({ seed: Seed, rotation: Schema.OptionFromOptionalKey(Rotation) })

export const createBaseBoard = Effect.fn("createBaseBoard")(function* (
	input: typeof Input.Encoded,
): Effect.fn.Return<Board, Schema.SchemaError> {
	const { seed, rotation } = yield* Schema.decodeEffect(Input)(input)
	const topology = yield* baseTopology
	const setup = yield* createFaces({ seed, rotation })
	const sea = yield* createSeaFrames({ seed, coast: topology.coast })

	const hexes = yield* Effect.forEach(
		topology.hexes,
		hex =>
			HashMap.get(setup.faces, hex.id).pipe(
				Effect.fromOption,
				// Face generation covers every cell in the fixed base topology; absence is a generator defect.
				Effect.orDie,
				Effect.map(face => ({ ...hex, face })),
			),
		{ concurrency: 1 },
	)

	return {
		version: "base-2025-v2",
		seed,
		rotation: setup.rotation,
		...topology,
		...sea,
		hexes,
		robber: setup.robber,
	}
})
