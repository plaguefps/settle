import type { Axial, HexFace, ProductiveTerrain, RollNumber } from "./schema"
import { Array, Effect, Number, Option, Order, Schema } from "effect"
import { Rotation } from "./schema"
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

const randomBelow = (seed: number) => {
	let state = seed >>> 0

	return (bound: number): number => {
		const limit = 0x100000000 - (0x100000000 % bound)
		let value: number

		do {
			state = (state + 0x6d2b79f5) >>> 0
			let mixed = Math.imul(state ^ (state >>> 15), state | 1)
			mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
			value = (mixed ^ (mixed >>> 14)) >>> 0
		} while (value >= limit)

		return value % bound
	}
}

export const seededShuffle = <A>({
	seed,
	values,
}: {
	readonly seed: number
	readonly values: readonly A[]
}): A[] => {
	const random = randomBelow(seed)
	const shuffled = [...values]

	for (let index = shuffled.length - 1; index > 0; index--) {
		const swap = random(index + 1)
		const a = Array.getUnsafe(shuffled, index)
		const b = Array.getUnsafe(shuffled, swap)
		shuffled[index] = b
		shuffled[swap] = a
	}

	return shuffled
}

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

export const createFaces = ({
	seed,
	rotation: requestedRotation,
}: {
	readonly seed: number
	readonly rotation?: Rotation
}) => {
	const rotation =
		requestedRotation ??
		Effect.runSync(Schema.decodeUnknownEffect(Rotation)(randomBelow(seed ^ 0xa341316c)(6)))

	const terrainBag: readonly (ProductiveTerrain | "desert")[] = [
		...Array.flatMap(terrainCounts, ([terrain, count]) => Array.replicate(terrain, count)),
		"desert",
	]

	const terrains = seededShuffle({ seed: seed ^ 0xc8013ea4, values: terrainBag })

	// Terrain uses row order so changing the disc start never moves the desert.
	const cells = Array.sort(
		spiral(0),
		Order.combine(
			Order.mapInput(Number.Order, (p: Axial) => p.r),
			Order.mapInput(Number.Order, (p: Axial) => p.q),
		),
	)

	const terrainAt = (cell: Axial) =>
		Array.getUnsafe(
			terrains,
			Option.getOrThrow(Array.findFirstIndex(cells, candidate => hexId(candidate) === hexId(cell))),
		)

	const desert = Array.getUnsafe(cells, terrains.indexOf("desert"))
	const faces = new Map<string, HexFace>()
	let token = 0

	for (const cell of spiral(rotation)) {
		const terrain = terrainAt(cell)

		if (terrain === "desert") faces.set(hexId(cell), { terrain })
		else {
			faces.set(hexId(cell), { terrain, number: Array.getUnsafe(NUMBER_SEQUENCE, token) })
			token++
		}
	}

	return {
		rotation,
		robber: hexId(desert),
		faceAt: (cell: Axial): HexFace => {
			const face = faces.get(hexId(cell))

			if (face === undefined) throw new Error("Cell is outside the base board")

			return face
		},
	}
}
