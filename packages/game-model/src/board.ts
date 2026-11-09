import { Effect, HashMap, Schema } from "effect"
import { Board, Rotation, Seed } from "./schema"
import { createSeaFrames } from "./sea-frames"
import { createFaces } from "./setup"
import { baseTopology } from "./topology"

const topology = Effect.runSync(baseTopology)

const Input = Schema.Struct({ seed: Seed, rotation: Schema.OptionFromOptionalKey(Rotation) })

export const createBaseBoard = (input: typeof Input.Encoded): Board => {
	const { seed, rotation } = Schema.decodeSync(Input)(input)

	return Effect.runSync(
		Effect.gen(function* () {
			const setup = yield* createFaces({ seed, rotation })
			const sea = yield* createSeaFrames({ seed, coast: topology.coast })

			const hexes = yield* Effect.forEach(topology.hexes, hex =>
				HashMap.get(setup.faces, hex.id).pipe(
					Effect.fromOption,
					Effect.orDie,
					Effect.map(face => ({ ...hex, face })),
				),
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
		}),
	)
}
