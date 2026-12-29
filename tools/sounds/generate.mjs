/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console,
   effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-number,
   effecttsgo/prefer-effect-record, effecttsgo/strict-boolean-expressions --
   It only renders files, so it uses Node alone. Importing the Effect platform for Node here would
   also bring Node's types into every other script. */
import { execFileSync } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { finish, loudness, peakOf, rate, samples, seeded, track } from "./materials.mjs"
import { recipes } from "./recipes.mjs"

/**
 * Makes every sound of the game from nothing, the same each time:
 *
 *   vpr sounds
 *
 * It needs `ffmpeg` with libmp3lame. It replaces what is in `public/sounds`, and then measures the
 * files it made, as MP3 moves a sound a little: `apps/web/src/audio/measured.ts` says where each
 * take is, and when it is first heard. The table it prints is for whoever tunes `recipes.mjs`.
 */
const root = fileURLToPath(new URL("../../", import.meta.url))

const folder = join(root, "public/sounds")

const measuredFile = join(root, "apps/web/src/audio/measured.ts")

/** Quiet between takes, in seconds. */
const apart = 0.07

/** Firefox and Safari keep the padding of an MP3, and so are up to 25 ms late. A take leaves room for it. */
const padding = 0.03

const lead = 0.008

const fileOf = id => `${id.replaceAll("-", "_")}.mp3`

const ffmpeg = (options, input) =>
	execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...options], {
		input,
		maxBuffer: 2 ** 28,
	})

const raw = ["-f", "f32le", "-ar", String(rate), "-ac", "1"]

const mp3 = ["-map_metadata", "-1", "-codec:a", "libmp3lame", "-b:a", "64k", "-bitexact", "-y"]

const encode = (sound, path) =>
	ffmpeg([...raw, "-i", "pipe:0", ...mp3, path], Buffer.from(Float32Array.from(sound).buffer))

const decode = path => {
	const bytes = ffmpeg(["-i", path, ...raw, "pipe:1"])

	return Float64Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4))
}

/** The peak between the samples too, as a loudspeaker makes it. */
const truePeak = path => {
	const bytes = ffmpeg(["-i", path, "-f", "f32le", "-ar", String(rate * 4), "pipe:1"])

	return peakOf(Float64Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4)))
}

/** Joins the takes of one sound with quiet between them. */
const layOut = takes => {
	const quiet = samples(apart)
	const whole = new Float64Array(takes.reduce((sum, take) => sum + take.length + quiet, quiet))
	let at = quiet

	const starts = takes.map(take => {
		const start = at

		whole.set(take, start)
		at += take.length + quiet

		return start
	})

	return { whole, starts }
}

const render = (id, { lasts, lufs, takes = 1, make }) =>
	Array.from({ length: takes }, (_, take) => {
		const random = seeded(`${id} ${take}`)
		const dry = track(lasts)

		make(dry, random)

		const early = takes === 1 ? samples(lead) : 0
		const sound = finish(dry, lufs)
		const whole = new Float64Array(sound.length + early)

		whole.set(sound, early)

		return whole
	})

const firstAbove = (sound, share) => {
	const floor = peakOf(sound) * share

	return sound.findIndex(sample => Math.abs(sample) > floor)
}

/** Where a take really is in the decoded file: from just before it is heard, for as long as it lasts. */
const locate = (heard, start, length) => {
	const early = start - samples(apart / 2)
	const from = early + firstAbove(heard.subarray(early, start + length), 0.003) - samples(0.003)

	return { from: Math.max(0, from), to: Math.min(heard.length, start + length + samples(padding)) }
}

/** The power in each of `size / 2` bands of a frame, by a fast Fourier transform. */
const powers = frame => {
	const size = frame.length

	if (size === 1) return { re: [frame[0]], im: [0] }
	const even = powers(frame.filter((_, i) => i % 2 === 0))
	const odd = powers(frame.filter((_, i) => i % 2 === 1))
	const re = new Float64Array(size)
	const im = new Float64Array(size)

	for (let bin = 0; bin < size / 2; bin += 1) {
		const angle = (-2 * Math.PI * bin) / size
		const real = odd.re[bin] * Math.cos(angle) - odd.im[bin] * Math.sin(angle)
		const imaginary = odd.re[bin] * Math.sin(angle) + odd.im[bin] * Math.cos(angle)

		re[bin] = even.re[bin] + real
		im[bin] = even.im[bin] + imaginary
		re[bin + size / 2] = even.re[bin] - real
		im[bin + size / 2] = even.im[bin] - imaginary
	}

	return { re, im }
}

/** Middle of the spectrum in hertz, and the shares of the energy below 250 Hz and above 6 kHz. */
const spectrum = sound => {
	const size = 1024
	const bands = Array.from({ length: size / 2 }, (_, bin) => (bin * rate) / size)
	const power = new Float64Array(size / 2)

	for (let begin = 0; begin < sound.length; begin += size) {
		const { re, im } = powers(
			Float64Array.from(
				{ length: size },
				(_, i) => (sound[begin + i] ?? 0) * Math.sin((Math.PI * i) / size) ** 2,
			),
		)

		bands.forEach((_, bin) => {
			power[bin] += re[bin] ** 2 + im[bin] ** 2
		})
	}

	const total = power.reduce((sum, value) => sum + value, 0)

	const share = within =>
		bands.reduce((sum, hz, bin) => sum + (within(hz) ? power[bin] : 0), 0) / total

	return {
		centroid: bands.reduce((sum, hz, bin) => sum + hz * power[bin], 0) / total,
		deep: share(hz => hz < 250),
		shrill: share(hz => hz > 6000),
	}
}

const db = value => 20 * Math.log10(value)

const round = value => Math.round(value * 1000) / 1000

mkdirSync(folder, { recursive: true })

for (const old of readdirSync(folder)) rmSync(join(folder, old))

const rows = []

const entries = Object.entries(recipes).map(([id, recipe]) => {
	const takes = render(id, recipe)
	const path = join(folder, fileOf(id))
	const { whole, starts } = takes.length > 1 ? layOut(takes) : { whole: takes[0], starts: [0] }

	encode(whole, path)

	const heard = decode(path)
	const peak = db(truePeak(path)).toFixed(1)

	const slices = takes.map((take, i) => {
		const { from, to } =
			takes.length > 1 ? locate(heard, starts[i], take.length) : { from: 0, to: heard.length }

		const cut = heard.subarray(from, to)
		const contact = firstAbove(cut, 0.3) / rate
		const { centroid, deep, shrill } = spectrum(cut)
		const edge = Math.max(Math.abs(cut[0]), Math.abs(cut.at(-1)))

		rows.push({
			sound: takes.length > 1 ? `${id} ${i + 1}` : id,
			ms: Math.round((cut.length / rate) * 1000),
			LUFS: loudness(cut).toFixed(1),
			"file dBTP": peak,
			"onset ms": Math.round(contact * 1000),
			"quiet end ms": Math.round(
				((cut.length - 1 - cut.findLastIndex(s => Math.abs(s) > 0.001)) / rate) * 1000,
			),
			"centroid Hz": Math.round(centroid),
			"<250 %": (deep * 100).toFixed(0),
			">6k %": (shrill * 100).toFixed(1),
			"edge dB": Math.round(db(edge + 1e-9)),
			"DC dB": Math.round(db(Math.abs(cut.reduce((sum, s) => sum + s, 0) / cut.length) + 1e-9)),
		})

		return { start: round(from / rate), duration: round(cut.length / rate), contact }
	})

	// The takes of a sound begin alike, so one number stands for them all.
	const contact = Math.round(
		(slices.reduce((sum, slice) => sum + slice.contact, 0) / slices.length) * 1000,
	)

	const places = slices.map(({ start, duration }) => `{ start: ${start}, duration: ${duration} },`)

	return `"${id}": { src: "/sounds/${fileOf(id)}", contact: ${contact}, slices: [${takes.length > 1 ? places.join("") : ""}] },`
})

writeFileSync(
	measuredFile,
	`// Written by \`vpr sounds\`, which measured the files it made. Do not edit.

/** Each file, the milliseconds until it is first heard, and its takes, in seconds. */
export const measured = {
${entries.join("\n")}
} as const
`,
)

execFileSync("vp", ["fmt", "--write", measuredFile], { cwd: root, stdio: "ignore" })

console.table(rows)
