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

export function rollDice(): [number, number] {
	return [rollDie(), rollDie()]
}
