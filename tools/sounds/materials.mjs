/* oxlint-disable effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-number,
   effecttsgo/missing-pipeable-signature, effecttsgo/strict-boolean-expressions --
   Plain number crunching over sample buffers, in Node alone. */

/**
 * What the game is made of: painted wood, stiff paper, bone dice, wooden tines, and the cloth-covered
 * table that all of it lands on. Each function adds one contact to a track of samples.
 */
export const rate = 44_100

export const samples = seconds => Math.round(seconds * rate)

export const track = seconds => new Float64Array(samples(seconds))

/** Repeatable random numbers from 0 to 1. Every sound starts its own from its name. */
export const seeded = name => {
	let state = 2_166_136_261

	for (const letter of name) state = Math.imul(state ^ letter.codePointAt(0), 16_777_619)

	return () => {
		state = (state + 0x6d_2b_79_f5) | 0
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state)

		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed

		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
	}
}

const decibels = db => 10 ** (db / 20)

/**
 * Strikes something that rings in `modes`, each `[hertz, level, seconds to fall by 60 dB]`. A soft
 * thing touches for longer, which wakes fewer of the high modes. `tick` is the noise of the contact.
 */
const strike = (into, { at, db = 0, modes, contact, tick = 0, random }) => {
	const level = decibels(db)
	const touching = Math.max(2, samples(contact))
	const begin = samples(at)

	const blow = Float64Array.from(
		{ length: touching },
		(_, i) => (Math.sin((Math.PI * (i + 0.5)) / touching) * Math.PI) / (2 * touching),
	)

	for (const [hertz, amount, fall] of modes) {
		const turn = (2 * Math.PI * hertz) / rate
		const keep = 10 ** (-3 / (fall * rate))
		const last = Math.min(into.length, begin + touching + samples(fall * 1.3))
		let one = 0
		let two = 0

		for (let i = begin; i < last; i += 1) {
			const push = (blow[i - begin] ?? 0) * Math.sin(turn)
			const next = 2 * keep * Math.cos(turn) * one - keep * keep * two + push

			two = one
			one = next
			into[i] += next * amount * level
		}
	}

	if (tick > 0) {
		const hiss = bandpass(1900, 0.7)
		const last = Math.min(into.length, begin + samples(0.02))

		for (let i = begin; i < last; i += 1) {
			const age = (i - begin) / rate

			into[i] +=
				hiss(random() * 2 - 1) * tick * level * Math.min(1, age / 0.0006) * Math.exp(-age / 0.0032)
		}
	}
}

/** A band-pass that can be swept. `q` is how narrow it is. */
const bandpass = (hertz, q) => {
	let low = 0
	let band = 0

	return (input, centre = hertz) => {
		const g = Math.tan((Math.PI * Math.min(centre, 12_000)) / rate)
		const high = (input - low - (g + 1 / q) * band) / (1 + g * (g + 1 / q))
		const middle = g * high + band

		band = g * high + middle
		low = g * middle + low + g * middle

		return middle / q
	}
}

/** The table: a wooden top under cloth, which gives everything the same short, low answer. */
export const table = (into, { at, db = 0, weight = 1, random }) =>
	strike(into, {
		at,
		db,
		random,
		contact: 0.0032 * weight,
		tick: 0.05,
		modes: [
			[124 / weight ** 0.3, 0.5, 0.12 * weight],
			[196 / weight ** 0.3, 0.6, 0.11 * weight],
			[283, 0.6, 0.09],
			[431, 0.4, 0.06],
		],
	})

/** A block of painted wood of pitch `hertz`. `ring` above 1 is longer and more hollow. */
export const block = (into, { at, db = 0, hertz, ring = 1, random }) =>
	strike(into, {
		at,
		db,
		random,
		contact: 0.0007 + 0.18 / hertz,
		tick: 0.3,
		modes: [
			[hertz, 1, 0.13 * ring],
			[hertz * 1.62, 0.62, 0.09 * ring],
			[hertz * 2.41, 0.45, 0.06 * ring],
			[hertz * 3.37, 0.26, 0.04],
			[hertz * 4.9, 0.12, 0.028],
		],
	})

/** A thin stick, whose bending modes lie further apart than a block's. */
export const stick = (into, { at, db = 0, hertz, random }) =>
	strike(into, {
		at,
		db,
		random,
		contact: 0.0006,
		tick: 0.35,
		modes: [
			[hertz, 1, 0.11],
			[hertz * 2.756, 0.5, 0.055],
			[hertz * 5.404, 0.12, 0.025],
		],
	})

/** One knock of a bone die, on the table or on the other die. */
export const bone = (into, { at, db = 0, hertz, random }) =>
	strike(into, {
		at,
		db,
		random,
		contact: 0.00035,
		tick: 0.3,
		modes: [
			[hertz, 1, 0.034],
			[hertz * 1.47, 0.7, 0.026],
			[hertz * 2.09, 0.4, 0.018],
			[hertz * 0.38, 0.6, 0.05],
		],
	})

/** The game's voice: a wooden tine over a small box, between a kalimba and a marimba. */
export const tine = (into, { at, db = 0, hertz, ring = 1, random }) =>
	strike(into, {
		at,
		db,
		random,
		contact: 0.0011,
		tick: 0.12,
		modes: [
			[hertz, 1, 0.95 * ring * (440 / hertz) ** 0.35],
			[hertz * 2.003, 0.1, 0.4 * ring],
			[hertz * 3.93, 0.2, 0.13],
			[hertz * 6.1, 0.05, 0.05],
			[214, 0.22, 0.07],
		],
	})

/**
 * Paper that moves for `lasts` seconds while its pitch goes from `from` to `to`. `peak` is where in
 * that time it is loudest, and `flutter` how much it flaps.
 */
export const paper = (
	into,
	{ at, db = 0, lasts, from, to = from, peak = 0.2, flutter = 0.6, q = 0.9, random },
) => {
	const band = bandpass(from, q)
	const flap = bandpass(75, 0.7)
	const begin = samples(at)
	const length = samples(lasts)
	const level = decibels(db)

	for (let i = 0; i < length && begin + i < into.length; i += 1) {
		const t = i / length

		const swell =
			t < peak ? Math.sin((Math.PI * t) / (2 * peak)) ** 2 : ((1 - t) / (1 - peak)) ** 2.2

		const flapping = 1 - flutter + flutter * Math.min(2, Math.abs(flap(random() * 2 - 1)) * 22)

		into[begin + i] += band(random() * 2 - 1, from * (to / from) ** t) * swell * flapping * level
	}
}

/** A card that lands flat: a short slap of paper, and the table under it. */
export const slap = (into, { at, db = 0, hertz = 1900, random }) => {
	paper(into, {
		at,
		db,
		lasts: 0.045,
		from: hertz,
		to: hertz * 0.7,
		peak: 0.08,
		flutter: 0.3,
		random,
	})
	table(into, { at: at + 0.002, db: db - 9, weight: 0.7, random })
}

/** Something that slides over the cloth. */
export const slide = (into, { at, db = 0, lasts, random }) =>
	paper(into, { at, db, lasts, from: 420, to: 620, peak: 0.45, flutter: 0.45, q: 0.8, random })

/** The room every sound is heard in: a few early reflections, and a short, dark tail. */
const room = dry => {
	const wet = new Float64Array(dry.length)

	for (const [delay, gain] of [
		[0.0067, 0.3],
		[0.0113, 0.22],
		[0.0179, 0.17],
		[0.0241, 0.12],
	]) {
		const by = samples(delay)

		for (let i = by; i < dry.length; i += 1) wet[i] += dry[i - by] * gain
	}

	for (const delay of [0.0297, 0.0371, 0.0411, 0.0437]) {
		const by = samples(delay)
		const line = new Float64Array(by)
		const back = 10 ** ((-3 * delay) / 0.34)
		let dull = 0

		for (let i = 0; i < dry.length; i += 1) {
			const heard = line[i % by]

			dull += (heard - dull) * 0.36
			line[i % by] = dry[i] + dull * back
			wet[i] += heard * 0.11
		}
	}

	return dry.map((sample, i) => sample + wet[i] * 0.55)
}

/** A second-order filter with the usual `b` and `a` coefficients. */
const biquad = ([b0, b1, b2, a1, a2]) => {
	let [x1, x2, y1, y2] = [0, 0, 0, 0]

	return x => {
		const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2

		;[x2, x1, y2, y1] = [x1, x, y1, y]

		return y
	}
}

const pass = (hertz, q, high) => {
	const w = (2 * Math.PI * hertz) / rate
	const alpha = Math.sin(w) / (2 * q)
	const a0 = 1 + alpha
	const edge = high ? 1 + Math.cos(w) : 1 - Math.cos(w)

	return biquad([
		edge / 2 / a0,
		(high ? -edge : edge) / a0,
		edge / 2 / a0,
		(-2 * Math.cos(w)) / a0,
		(1 - alpha) / a0,
	])
}

const throughAll = (sound, filters) =>
	sound.map(sample => filters.reduce((heard, filter) => filter(heard), sample))

/** The weighting of ITU-R BS.1770: a lift of the highs, and a cut of the lows. */
const weighted = sound => {
	const tan = Math.tan((Math.PI * 1681.974) / rate)
	const lift = 10 ** (3.99984 / 20)
	const mid = lift ** 0.499_666_77
	const q = 0.707_175_24
	const a0 = 1 + tan / q + tan * tan

	const shelf = biquad([
		(lift + (mid * tan) / q + tan * tan) / a0,
		(2 * (tan * tan - lift)) / a0,
		(lift - (mid * tan) / q + tan * tan) / a0,
		(2 * (tan * tan - 1)) / a0,
		(1 - tan / q + tan * tan) / a0,
	])

	return throughAll(sound, [shelf, pass(38.135, 0.500_327, true)])
}

/** The loudest 400 ms of a sound, in LUFS. A shorter one counts the silence around it. */
export const loudness = sound => {
	const heard = weighted(sound)
	const window = samples(0.4)
	let sum = 0
	let most = 0

	for (let i = 0; i < heard.length; i += 1) {
		sum += heard[i] ** 2

		if (i >= window) sum -= heard[i - window] ** 2
		most = Math.max(most, sum)
	}

	return -0.691 + 10 * Math.log10(most / window)
}

export const peakOf = sound => sound.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0)

const highest = decibels(-3)

/** Bends what goes above two thirds of the ceiling, so a hard contact is rounded and never clipped. */
const soften = sample => {
	const knee = highest * 0.66
	const over = Math.abs(sample) - knee

	return over <= 0
		? sample
		: Math.sign(sample) * (knee + (highest - knee) * Math.tanh(over / (highest - knee)))
}

/**
 * The one finish for every sound: the room, no rumble and no glare, its `lufs`, and an end that
 * fades. It cuts what is too quiet to hear.
 */
export const finish = (dry, lufs) => {
	const clean = throughAll(room(dry), [
		pass(90, 0.707, true),
		pass(6800, 0.6, false),
		pass(9500, 0.707, false),
	])

	let done = clean

	// Rounding the peaks takes some loudness away, so it goes round again.
	for (let gain = 1, round = 0; round < 6; round += 1) {
		gain *= decibels(lufs - loudness(done))
		done = clean.map(sample => soften(sample * gain))
	}

	const floor = peakOf(done) * decibels(-50)
	const end = done.findLastIndex(sample => Math.abs(sample) > floor) + 1
	const fade = Math.min(end, samples(0.05))

	return done
		.slice(0, end)
		.map((sample, i) => sample * Math.sin((Math.PI / 2) * Math.min(1, (end - i) / fade)) ** 2)
}
