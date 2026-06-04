import type { BoardSnapshot } from "@/shared/game/protocol/state/board"
import { Effect } from "effect"
import { BoardGenerationError } from "@/shared/errors/game"
import {
	HEX_COUNT,
	HEX_NEIGHBORS,
	PORT_SLOTS,
	STANDARD_NUMBER_SEQUENCE,
} from "@/shared/game/topology/hexes"
import { STANDARD_TERRAIN_COUNTS, TERRAINS, type Resource, type Terrain } from "@/shared/game/types"

function buildTerrainPool(): Terrain[] {
	const pool: Terrain[] = []
	for (const terrain of TERRAINS) {
		const count = STANDARD_TERRAIN_COUNTS[terrain]
		for (let i = 0; i < count; i++) pool.push(terrain)
	}
	return pool
}

const TERRAIN_POOL = buildTerrainPool()

/** Validate terrain counts. */
export function validateTerrainCounts(terrains: readonly Terrain[]): boolean {
	if (terrains.length !== HEX_COUNT) return false
	for (const terrain of TERRAINS) {
		if (terrains.filter(t => t === terrain).length !== STANDARD_TERRAIN_COUNTS[terrain]) {
			return false
		}
	}
	return true
}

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

function isHotNumber(n: number): boolean {
	return n === 6 || n === 8
}

function validateNumbers(numbers: (number | null)[]): boolean {
	for (let i = 0; i < HEX_COUNT; i++) {
		const a = numbers[i]
		if (a == null || !isHotNumber(a)) continue
		for (const j of HEX_NEIGHBORS[i] ?? []) {
			const b = numbers[j]
			if (b == null) continue
			if (isHotNumber(b)) return false
		}
	}
	return true
}

function assignNumbers(desertHexId: number, rng: () => number): number[] | null {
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

/** Generate board. */
export function generateBoard(seed: number): Effect.Effect<BoardSnapshot, BoardGenerationError> {
	return Effect.gen(function* () {
		const rng = mulberry32(seed)
		const terrains = shuffle(TERRAIN_POOL, rng)
		if (!validateTerrainCounts(terrains)) {
			return yield* new BoardGenerationError({
				reason: "Generated board has invalid terrain distribution",
			})
		}
		const desertHexId = terrains.indexOf("desert")

		const numbers = assignNumbers(desertHexId, rng)

		if (!numbers) {
			return yield* new BoardGenerationError({
				reason: "Failed to assign valid number tokens",
			})
		}

		const portPool = [
			...PORT_RESOURCES.map(resource => ({ type: "special_2" as const, resource })),
			...Array(4).fill({ type: "generic_3" as const, resource: null }),
		]
		const shuffledPorts = shuffle(portPool, rng)

		return {
			hexes: terrains.map((terrain, i) => ({
				terrain,
				number: terrain === "desert" ? null : numbers[i]!,
			})),
			ports: shuffledPorts.map((p, i) => ({
				type: p.type,
				resource: p.resource,
				intersectionIds: [...PORT_SLOTS[i]!.intersectionIds],
			})),
			robberHexId: desertHexId,
		}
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
