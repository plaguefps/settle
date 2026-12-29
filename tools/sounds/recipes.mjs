/* oxlint-disable effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-number --
   Plain number crunching over sample buffers, in Node alone. */
import { block, bone, paper, slap, slide, stick, table, tine } from "./materials.mjs"

/** G major pentatonic, the only notes the game knows. */
const notes = {
	g3: 196,
	b3: 246.94,
	d4: 293.66,
	e4: 329.63,
	g4: 392,
	a4: 440,
	b4: 493.88,
	d5: 587.33,
	e5: 659.26,
	g5: 783.99,
	a5: 880,
	b5: 987.77,
	d6: 1174.66,
}

/** How loud each kind of sound is, in LUFS over its loudest 400 ms. */
const levels = {
	/** Card after card lands. */
	tick: -31,
	/** What players do at the table, over and over. */
	move: -25,
	/** What the table should notice. */
	notice: -22,
	/** What asks this player to act. */
	call: -19,
	/** An award, and the end of the game. */
	feast: -17.5,
}

/** Plays `[note, seconds, decibels]` on the tines. */
const melody = (into, { at = 0, db = 0, ring = 1, random }, line) => {
	for (const [note, later, softer = 0] of line)
		tine(into, { at: at + later, db: db + softer, ring, hertz: notes[note], random })
}

/** `value`, up to `share` of it higher or lower. */
const about = (value, share, random) => value * (1 + (random() * 2 - 1) * share)

const roadLands = (into, { at, db = 0, random }) => {
	const hertz = about(820, 0.07, random)

	stick(into, { at, db, hertz, random })
	stick(into, { at: at + about(0.026, 0.25, random), db: db - 5, hertz: hertz * 1.09, random })
	table(into, { at, db: db - 7, weight: 0.8, random })
}

/** A development card turned over on the table, which starts each of their four sounds. */
const turnsCard = (into, random) => {
	paper(into, { at: 0, db: -5, lasts: 0.09, from: 1500, to: 2600, peak: 0.6, random })
	slap(into, { at: 0.08, db: 0, random })
	melody(into, { at: 0.085, db: -7, random }, [
		["g4", 0],
		["d5", 0.012],
	])
}

/**
 * Every sound: how long it may last, how loud it is, and what makes it. One with `takes` is heard
 * often, and has that many takes for the player to choose from.
 */
export const recipes = {
	"road-built": {
		lasts: 0.3,
		lufs: levels.move,
		takes: 5,
		make: (into, random) => roadLands(into, { at: 0, random }),
	},
	"settlement-built": {
		lasts: 0.36,
		lufs: levels.move,
		takes: 5,
		make: (into, random) => {
			const hertz = about(500, 0.06, random)

			block(into, { at: 0, hertz, random })
			table(into, { at: 0, db: -4, random })
			block(into, { at: about(0.072, 0.12, random), db: -13, hertz: hertz * 1.04, random })
		},
	},
	"city-built": {
		lasts: 0.6,
		lufs: levels.move + 2.5,
		takes: 3,
		make: (into, random) => {
			const hertz = about(305, 0.05, random)

			block(into, { at: 0, hertz, ring: 1.5, random })
			block(into, { at: 0.007, db: -2, hertz: hertz * 1.72, random })
			table(into, { at: 0, db: 1, weight: 1.6, random })
			block(into, { at: about(0.092, 0.08, random), db: -10, hertz: hertz * 1.05, random })
			table(into, { at: 0.094, db: -10, random })
			tine(into, { at: 0.004, db: -8, hertz: notes.g4, ring: 0.4, random })
		},
	},
	"dice-roll": {
		lasts: 0.85,
		lufs: levels.notice - 1,
		takes: 6,
		make: (into, random) => {
			// Two dice hop, each hop lower and sooner than the last, and knock together once.
			for (const start of [0, about(0.045, 0.4, random)]) {
				const hertz = about(1650, 0.12, random)
				let at = start
				let hop = about(0.125, 0.15, random)
				let db = 0

				while (hop > 0.014 && at < 0.62) {
					bone(into, { at, db: db + random() * 2, hertz: about(hertz, 0.09, random), random })
					table(into, { at, db: db - 12, weight: 0.75, random })
					at += hop
					hop *= about(0.77, 0.09, random)
					db -= about(2.1, 0.35, random)
				}
			}

			bone(into, { at: about(0.19, 0.3, random), db: -5, hertz: 2150, random })
		},
	},
	"robber-out": {
		lasts: 1.2,
		lufs: levels.notice,
		make: (into, random) => {
			for (const [at, db] of [
				[0, 0],
				[0.15, -2],
			]) {
				block(into, { at, db, hertz: 290, ring: 1.6, random })
				table(into, { at, db: db - 1, weight: 1.5, random })
			}

			melody(into, { at: 0.3, db: -2, ring: 0.7, random }, [
				["e4", 0],
				["d4", 0.13],
				["b3", 0.27, 1],
			])
		},
	},
	"robber-moved": {
		lasts: 0.85,
		lufs: levels.move + 1.5,
		make: (into, random) => {
			// He takes half a second to cross the board, and then stands.
			slide(into, { at: 0, db: 1, lasts: 0.47, random })
			block(into, { at: 0.47, hertz: 262, ring: 1.4, random })
			table(into, { at: 0.47, db: 2, weight: 1.5, random })
		},
	},
	"card-stolen": {
		lasts: 0.5,
		lufs: levels.move,
		takes: 2,
		make: (into, random) => {
			paper(into, { at: 0, db: 3, lasts: 0.17, from: 900, to: 3000, peak: 0.7, random })
			melody(into, { at: 0.15, db: -4, ring: 0.35, random }, [
				["e5", 0],
				["b4", 0.075],
			])
		},
	},
	"card-discarded": {
		lasts: 0.42,
		lufs: levels.move,
		takes: 3,
		make: (into, random) => {
			let at = 0

			for (const db of [-3, -1, 0]) {
				paper(into, {
					at,
					db: db - 4,
					lasts: 0.06,
					from: about(2100, 0.1, random),
					to: 1300,
					random,
				})
				slap(into, { at: at + 0.03, db, hertz: about(1600, 0.12, random), random })
				at += about(0.075, 0.2, random)
			}

			block(into, { at, db: -11, hertz: 330, random })
		},
	},
	"development-bought": {
		lasts: 0.8,
		lufs: levels.move,
		make: (into, random) => {
			paper(into, { at: 0, db: 0, lasts: 0.2, from: 1300, to: 2300, peak: 0.5, random })
			slap(into, { at: 0.19, random })
			melody(into, { at: 0.2, db: -5, ring: 0.6, random }, [
				["d5", 0],
				["a5", 0.1],
			])
		},
	},
	"knight-played": {
		lasts: 1.1,
		lufs: levels.notice,
		make: (into, random) => {
			turnsCard(into, random)

			// A horse on the table top.
			for (const [at, db, hertz] of [
				[0.24, -7, 430],
				[0.31, -5, 390],
				[0.42, 0, 300],
			]) {
				block(into, { at, db, hertz, random })
				table(into, { at, db: db - 2, weight: 1.2, random })
			}

			melody(into, { at: 0.42, db: -4, ring: 0.7, random }, [
				["e4", 0],
				["b4", 0.012],
			])
		},
	},
	"road-building-played": {
		lasts: 1.05,
		lufs: levels.notice,
		make: (into, random) => {
			turnsCard(into, random)
			roadLands(into, { at: 0.24, db: -3, random })
			roadLands(into, { at: 0.38, db: -2, random })
			melody(into, { at: 0.24, db: -4, ring: 0.7, random }, [
				["a4", 0],
				["e5", 0.14],
			])
		},
	},
	"year-of-plenty-played": {
		lasts: 1.2,
		lufs: levels.notice,
		make: (into, random) => {
			turnsCard(into, random)
			melody(into, { at: 0.23, db: -4, ring: 0.8, random }, [
				["b4", 0],
				["d5", 0.08],
				["g5", 0.16],
				["b5", 0.24, -1],
			])
		},
	},
	"monopoly-played": {
		lasts: 1.15,
		lufs: levels.notice,
		make: (into, random) => {
			turnsCard(into, random)
			// Everything is raked in, down to one low note.
			paper(into, { at: 0.2, db: -5, lasts: 0.3, from: 2600, to: 900, peak: 0.6, random })
			melody(into, { at: 0.22, db: -5, ring: 0.45, random }, [
				["a5", 0],
				["g5", 0.05],
				["e5", 0.1],
				["d5", 0.15],
				["b4", 0.2],
				["g3", 0.28, 5],
				["g4", 0.28, 3],
			])
			table(into, { at: 0.5, db: -3, weight: 1.3, random })
		},
	},
	"bank-traded": {
		lasts: 0.6,
		lufs: levels.move,
		takes: 2,
		make: (into, random) => {
			paper(into, { at: 0, db: 0, lasts: 0.12, from: 2000, to: 1400, peak: 0.4, random })
			slap(into, { at: 0.1, random })
			block(into, { at: 0.2, db: -4, hertz: about(610, 0.03, random), random })
			tine(into, { at: 0.2, db: -6, hertz: notes.g4, ring: 0.45, random })
		},
	},
	/** An offer that waits for this player: two knocks at the door, and a question. */
	"trade-offered": {
		lasts: 1.2,
		lufs: levels.call,
		make: (into, random) => {
			for (const [at, db] of [
				[0, -3],
				[0.11, 0],
			]) {
				block(into, { at, db: db - 3, hertz: 720, random })
				tine(into, { at, db, hertz: notes.d5, ring: 0.5, random })
			}

			melody(into, { at: 0.27, random }, [
				["a5", 0],
				["d6", 0.1, -3],
			])
		},
	},
	/** An offer that asks nothing of this player. */
	"trade-proposed": {
		lasts: 0.5,
		lufs: levels.move,
		make: (into, random) => {
			paper(into, { at: 0, db: 0, lasts: 0.13, from: 1300, to: 1900, peak: 0.4, random })
			block(into, { at: 0.11, db: -5, hertz: 720, random })
			tine(into, { at: 0.11, db: -5, hertz: notes.d5, ring: 0.4, random })
		},
	},
	"trade-accepted": {
		lasts: 0.7,
		lufs: levels.notice,
		make: (into, random) => {
			block(into, { at: 0, db: -7, hertz: 610, random })
			melody(into, { at: 0, db: 0, ring: 0.55, random }, [
				["d5", 0],
				["g5", 0.09],
			])
		},
	},
	"trade-declined": {
		lasts: 0.5,
		lufs: levels.move,
		make: (into, random) => {
			block(into, { at: 0, db: -4, hertz: 390, random })
			block(into, { at: 0.1, db: -3, hertz: 310, random })
			melody(into, { at: 0, db: -3, ring: 0.25, random }, [
				["e4", 0],
				["b3", 0.1, 1],
			])
		},
	},
	"trade-countered": {
		lasts: 0.8,
		lufs: levels.notice,
		make: (into, random) => {
			paper(into, { at: 0, db: -3, lasts: 0.1, from: 1400, to: 2200, peak: 0.4, random })
			block(into, { at: 0.06, db: -7, hertz: 720, random })
			melody(into, { at: 0.06, db: 0, ring: 0.5, random }, [
				["d5", 0],
				["b4", 0.09],
				["e5", 0.18],
			])
		},
	},
	"trade-closed": {
		lasts: 0.45,
		lufs: levels.move - 1,
		make: (into, random) => {
			paper(into, { at: 0, db: 0, lasts: 0.15, from: 2100, to: 1100, peak: 0.25, random })
			block(into, { at: 0.13, db: -3, hertz: 330, random })
			table(into, { at: 0.13, db: -6, random })
		},
	},
	"trade-completed": {
		lasts: 0.95,
		lufs: levels.notice,
		make: (into, random) => {
			// The cards cross, and both ends are content.
			paper(into, { at: 0, db: -2, lasts: 0.1, from: 1300, to: 2300, peak: 0.5, random })
			paper(into, { at: 0.08, db: -2, lasts: 0.1, from: 2300, to: 1300, peak: 0.5, random })
			slap(into, { at: 0.17, db: -2, random })
			melody(into, { at: 0.17, db: 0, ring: 0.7, random }, [
				["g4", 0],
				["d5", 0.01],
				["b4", 0.12, -1],
				["g5", 0.13],
			])
		},
	},
	"turn-ended": {
		lasts: 0.3,
		lufs: levels.move - 3,
		takes: 3,
		make: (into, random) => {
			// A knuckle on the table, as one passes.
			const hertz = about(410, 0.05, random)

			block(into, { at: 0, db: 0, hertz, random })
			table(into, { at: 0, db: -3, random })
			block(into, { at: about(0.105, 0.08, random), db: -5, hertz: hertz * 1.06, random })
			table(into, { at: 0.105, db: -5, random })
		},
	},
	"award-earned": {
		lasts: 1.9,
		lufs: levels.feast,
		make: (into, random) => {
			table(into, { at: 0, db: 0, weight: 1.3, random })
			melody(into, { at: 0, random }, [
				["g4", 0],
				["b4", 0.1],
				["d5", 0.2],
				["g5", 0.3],
				["d5", 0.46, -3],
				["b5", 0.46, 1],
				["g4", 0.46, -2],
			])
		},
	},
	"game-won": {
		lasts: 3.6,
		lufs: levels.feast + 1,
		make: (into, random) => {
			for (const [at, db] of [
				[0, 0],
				[0.36, -2],
				[0.72, 0],
				[0.9, -3],
				[1.08, 0],
				[1.44, 2],
			]) {
				block(into, { at, db: db - 7, hertz: 262, ring: 1.4, random })
				table(into, { at, db: db - 3, weight: 1.4, random })
			}

			melody(into, { random, ring: 1.1 }, [
				["g3", 0, 1],
				["g4", 0],
				["b4", 0.12],
				["d5", 0.24],
				["g5", 0.36],
				["e5", 0.54, -1],
				["d5", 0.72],
				["g4", 0.72, -2],
				["g5", 0.9],
				["a5", 1.08],
				["d5", 1.08, -3],
				["g3", 1.44, 3],
				["g4", 1.46],
				["b4", 1.49],
				["d5", 1.52],
				["g5", 1.55],
				["b5", 1.6, 1],
			])
		},
	},
	"game-started": {
		lasts: 1.7,
		lufs: levels.notice,
		make: (into, random) => {
			// A riffle of the cards, ever faster, and the pieces shaken out of the box.
			for (let at = 0, gap = 0.042; at < 0.5; at += gap, gap = Math.max(0.013, gap * 0.94))
				paper(into, {
					at,
					db: at * 4,
					lasts: 0.03,
					from: about(1700, 0.2, random),
					peak: 0.1,
					flutter: 0.2,
					random,
				})

			slap(into, { at: 0.55, db: 1, random })

			for (let i = 0; i < 6; i += 1) {
				const at = 0.62 + i * about(0.045, 0.4, random)

				block(into, { at, db: -9 - i, hertz: about(620, 0.3, random), random })
				table(into, { at, db: -13, random })
			}

			melody(into, { at: 0.62, db: -1, random }, [
				["g4", 0],
				["d5", 0.13],
				["g5", 0.26],
			])
		},
	},
	"your-turn": {
		lasts: 1.6,
		lufs: levels.call + 0.5,
		make: (into, random) => {
			block(into, { at: 0, db: -8, hertz: 390, random })
			melody(into, { random }, [
				["g4", 0],
				["b4", 0.11],
				["d5", 0.22],
				["g5", 0.22, -2],
			])
		},
	},
	/** The last five seconds: a wooden clock, which hurries at the end. */
	"timer-ending": {
		lasts: 5,
		lufs: levels.notice,
		make: (into, random) => {
			const ticks = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.25, 3.5, 3.75, 4, 4.25, 4.5, 4.75]

			ticks.forEach((at, i) => {
				const db = -6 + at * 1.2
				const high = i % 2 === 0

				block(into, { at, db, hertz: high ? notes.d5 * 1.5 : notes.d5, random })
				tine(into, { at, db: db - 8, hertz: high ? notes.d5 : notes.a4, ring: 0.12, random })
				table(into, { at, db: db - 10, random })
			})
		},
	},
	"card-landed": {
		lasts: 0.14,
		lufs: levels.tick,
		takes: 8,
		make: (into, random) => {
			const hertz = about(1900, 0.18, random)

			paper(into, { at: 0, db: -7, lasts: 0.035, from: hertz * 1.2, peak: 0.6, random })
			slap(into, { at: about(0.022, 0.2, random), hertz, random })
		},
	},
}
