/**
 * Fair dice for production rolls: two independent uniform d6 faces.
 *
 * Uses crypto.getRandomValues with rejection sampling (no modulo bias).
 * Outcomes are not weighted, decked, or corrected toward any target distribution.
 *
 * A future room setting ("Balanced Die") may bias toward theoretical sum odds and
 * avoid repeat totals; that belongs in a separate change — not used here.
 */

/** Unbiased die face in [1, sides] using rejection sampling. */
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

/** Two independent fair d6 rolls; each face is equally likely. */
export function rollTwoDice(): [number, number] {
	return [rollDie(), rollDie()]
}
