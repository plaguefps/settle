/** Mulberry32 PRNG — deterministic [0, 1) floats from a numeric seed. */
export function createRng(seed: number): () => number {
	return () => {
		seed |= 0
		seed = (seed + 0x6d2b79f5) | 0
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

/** Fisher–Yates shuffle using the supplied RNG (does not mutate the input). */
export function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
	const copy = [...arr]
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1))
		const tmp = copy[i]!
		copy[i] = copy[j]!
		copy[j] = tmp
	}
	return copy
}
