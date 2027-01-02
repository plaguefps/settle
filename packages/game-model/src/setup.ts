import type { Axial, HexFace, HexId, ProductiveTerrain, RollNumber, Rotation } from "./schema"
import { Array, Effect, HashMap, Number, Option, Order, Random } from "effect"
import { hexId } from "./topology"

export const NUMBER_SEQUENCE: readonly RollNumber[] = [
	5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11,
]

const terrainCounts: readonly (readonly [ProductiveTerrain, number])[] = [
	["forest", 4],
	["pasture", 4],
	["fields", 4],
	["hills", 3],
	["mountains", 3],
]

export const spiral = (rotation: Rotation): readonly Axial[] => {
	const path: Axial[] = []

	const directions: readonly Axial[] = [
		{ q: -1, r: 1 },
		{ q: 0, r: 1 },
		{ q: 1, r: 0 },
		{ q: 1, r: -1 },
		{ q: 0, r: -1 },
		{ q: -1, r: 0 },
	]

	for (const radius of [2, 1]) {
		let q = 0
		let r = -radius

		for (const direction of directions) {
			for (let step = 0; step < radius; step++) {
				path.push({ q, r })
				q += direction.q
				r += direction.r
			}
		}
	}

	path.push({ q: 0, r: 0 })

	return Array.map(path, cell => {
		let { q, r } = cell

		for (let turn = 0; turn < rotation; turn++) [q, r] = [-r, q + r]

		return { q, r }
	})
}

type CreateFacesInput = {
	readonly seed: number
	readonly rotation: Option.Option<Rotation>
}

export const createFaces = ({ seed, rotation: requestedRotation }: CreateFacesInput) =>
	Effect.gen(function* () {
		const rotation = yield* Option.match(requestedRotation, {
			onSome: Effect.succeed,
			onNone: () =>
				Random.choice([0, 1, 2, 3, 4, 5] satisfies [Rotation, ...Rotation[]]).pipe(
					Random.withSeed(`${seed}:rotation`),
				),
		})

		const terrainBag: readonly (ProductiveTerrain | "desert")[] = [
			...Array.flatMap(terrainCounts, ([terrain, count]) => Array.replicate(terrain, count)),
			"desert",
		]

		const terrains = yield* Random.shuffle(terrainBag).pipe(Random.withSeed(`${seed}:terrain`))

		const cells = Array.sort(
			spiral(0),
			Order.combine(
				Order.mapInput(Number.Order, (p: Axial) => p.r),
				Order.mapInput(Number.Order, (p: Axial) => p.q),
			),
		)

		const terrainAt = HashMap.fromIterable(Array.zip(Array.map(cells, hexId), terrains))

		const desert = yield* Array.findFirst(
			Array.zip(cells, terrains),
			([, terrain]) => terrain === "desert",
		).pipe(Effect.fromOption)

		let token = 0

		const faces = yield* Effect.forEach(
			spiral(rotation),
			cell =>
				Effect.gen(function* () {
					const terrain = yield* HashMap.get(terrainAt, hexId(cell)).pipe(Effect.fromOption)

					if (terrain === "desert") {
						return [hexId(cell), { terrain }] satisfies [ReturnType<typeof hexId>, HexFace]
					}

					const number = yield* Array.get(NUMBER_SEQUENCE, token).pipe(Effect.fromOption)

					token++

					return [hexId(cell), { terrain, number }] satisfies [ReturnType<typeof hexId>, HexFace]
				}),
			{ concurrency: 1 },
		)

		return {
			rotation,
			robber: hexId(desert[0]),
			faces: HashMap.fromIterable<HexId, HexFace>(faces),
		}
		// The spiral covers all 19 cells and consumes exactly the 18 non-desert number tokens.
	}).pipe(Effect.orDie)
