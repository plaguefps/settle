/** Ways to roll each production number on two fair six-sided dice (out of 36). */
export const DICE_SUM_OUTCOMES: Record<number, number> = {
	2: 1,
	3: 2,
	4: 3,
	5: 4,
	6: 5,
	7: 6,
	8: 5,
	9: 4,
	10: 3,
	11: 2,
	12: 1,
}

/**
 * Unbiased die face in [1, sides] using rejection sampling (no modulo bias).
 * Uses crypto.getRandomValues for fair rolls on Workers and in tests.
 */
export function rollDie(sides = 6): number {
	if (!Number.isInteger(sides) || sides < 1) {
		throw new RangeError(`rollDie: sides must be a positive integer, got ${sides}`)
	}

	const limit = Math.floor(256 / sides) * sides
	const buf = new Uint8Array(1)

	while (true) {
		crypto.getRandomValues(buf)
		const byte = buf[0]!
		if (byte < limit) return (byte % sides) + 1
	}
}

/** Roll two independent fair d6; returns values in [1, 6]. */
export function rollTwoDice(): [number, number] {
	return [rollDie(), rollDie()]
}
