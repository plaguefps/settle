import { Result } from "better-result"
import { BoardGenerationError } from "@/errors/game"
import type { BoardMode, Resource, Terrain } from "../types"
import {
	HEX_COUNT,
	HEX_NEIGHBORS,
	PORT_INTERSECTIONS,
	SPIRAL_HEX_ORDER,
	STANDARD_NUMBER_SEQUENCE,
} from "../topology/hexes"
import type { BoardSnapshot } from "../protocol/messages"

const TERRAIN_POOL: Terrain[] = [
	...Array<Terrain>(4).fill("forest"),
	...Array<Terrain>(4).fill("pasture"),
	...Array<Terrain>(4).fill("fields"),
	...Array<Terrain>(3).fill("hills"),
	...Array<Terrain>(3).fill("mountains"),
	"desert",
]

const PORT_RESOURCES: Resource[] = ["lumber", "brick", "wool", "grain", "ore"]

function shuffle<T>(arr: T[], rng: () => number): T[] {
	const copy = [...arr]
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1))
		const tmp = copy[i]!
		copy[i] = copy[j]!
		copy[j] = tmp
	}
	return copy
}

function validateNumbers(numbers: (number | null)[]): boolean {
	for (let i = 0; i < HEX_COUNT; i++) {
		const a = numbers[i]
		if (a === null) continue
		for (const j of HEX_NEIGHBORS[i] ?? []) {
			const b = numbers[j]
			if (b === null) continue
			if ((a === 6 && b === 8) || (a === 8 && b === 6)) return false
		}
	}
	return true
}

function assignNumbersSpiral(desertHexId: number): number[] {
	const numbers: (number | null)[] = Array(HEX_COUNT).fill(null)
	let seqIdx = 0
	for (const hexId of SPIRAL_HEX_ORDER) {
		if (hexId === desertHexId) continue
		numbers[hexId] = STANDARD_NUMBER_SEQUENCE[seqIdx++]!
	}
	return numbers as number[]
}

function assignNumbersRandom(desertHexId: number, rng: () => number): number[] | null {
	const tokens = [...STANDARD_NUMBER_SEQUENCE]
	for (let attempt = 0; attempt < 500; attempt++) {
		const shuffled = shuffle(tokens, rng)
		const numbers: (number | null)[] = Array(HEX_COUNT).fill(null)
		let idx = 0
		for (let h = 0; h < HEX_COUNT; h++) {
			if (h === desertHexId) continue
			numbers[h] = shuffled[idx++]!
		}
		if (validateNumbers(numbers)) return numbers as number[]
	}
	return null
}

export function generateBoard(
	mode: BoardMode,
	seed: number,
): Result<BoardSnapshot, BoardGenerationError> {
	const rng = mulberry32(seed)
	const terrains = shuffle(TERRAIN_POOL, rng)
	const desertHexId = terrains.indexOf("desert")

	const numbers =
		mode === "standard_spiral"
			? assignNumbersSpiral(desertHexId)
			: assignNumbersRandom(desertHexId, rng)

	if (!numbers) {
		return Result.err(
			new BoardGenerationError({ reason: "Failed to assign valid number tokens" }),
		)
	}

	const portPool = [
		...PORT_RESOURCES.map((resource) => ({ type: "special_2" as const, resource })),
		...Array(4).fill({ type: "generic_3" as const, resource: null }),
	]
	const shuffledPorts = shuffle(portPool, rng)

	return Result.ok({
		hexes: terrains.map((terrain, i) => ({
			terrain,
			number: terrain === "desert" ? null : numbers[i]!,
		})),
		ports: shuffledPorts.map((p, i) => ({
			type: p.type,
			resource: p.resource,
			intersectionId: PORT_INTERSECTIONS[i]!,
		})),
		robberHexId: desertHexId,
	})
}

function mulberry32(seed: number) {
	return () => {
		seed |= 0
		seed = (seed + 0x6d2b79f5) | 0
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

export { validateNumbers, mulberry32 as createRng }
