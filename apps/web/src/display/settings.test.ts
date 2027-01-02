import { Effect } from "effect"
import { KeyValueStore } from "effect/persistence"
import { describe, expect, it } from "vite-plus/test"
import { drawnStep, factorOf, readScale, saveScale, ScaleChoice } from "./settings"

const inBrowser = <A, E>(body: Effect.Effect<A, E, KeyValueStore.KeyValueStore>): Promise<A> =>
	body.pipe(Effect.provide(KeyValueStore.layerMemory), Effect.runPromise)

/** Reads the two sizes a query asks for, as a window of `width` by `height` does. */
const windowOf = (width: number, height: number) => (query: string) => {
	const least = /width >= ([\d.]+)px/.exec(query)?.[1]
	const lowest = /height >= ([\d.]+)px/.exec(query)?.[1] ?? 0

	return width >= Number(least) && height >= Number(lowest)
}

describe("the size of the interface", () => {
	it.each([
		["a phone", 390, 844, "1"],
		["a window with a layout of its own", 1340, 800, "1"],
		["a small laptop", 1366, 650, "0.9"],
		["a laptop", 1440, 790, "1"],
		["a low laptop window", 1440, 600, "0.9"],
		["a full HD screen", 1920, 950, "1"],
		["a full HD screen without a browser around it", 1920, 1080, "1"],
		["a wide but low window", 2560, 800, "1"],
		["a 1440p screen", 2560, 1300, "1.5"],
		["an ultrawide screen", 3440, 1300, "1.5"],
		["a 4K screen", 3840, 2030, "2.5"],
	] as const)("suits %s by itself", (_, width, height, drawn) => {
		expect(drawnStep({ choice: "auto", matches: windowOf(width, height) })).toBe(drawn)
	})

	it.each([
		["0.9", 2560, 1300, "0.9"],
		["1", 2560, 1300, "1"],
		["1", 1366, 768, "0.9"],
		["1.25", 1920, 950, "1.25"],
		["1.25", 1700, 950, "1"],
		["1.75", 2560, 1300, "1.75"],
		["2.5", 2560, 1300, "1.75"],
		["2.5", 1280, 800, "1"],
	] as const)("at %s in a window of %i by %i is %s", (choice, width, height, drawn) => {
		expect(drawnStep({ choice, matches: windowOf(width, height) })).toBe(drawn)
	})

	it("never leaves the table less room than it needs", () => {
		for (const choice of ScaleChoice.literals)
			for (let width = 1341; width <= 3840; width += 7) {
				const drawn = drawnStep({ choice, matches: windowOf(width, 2160) })

				expect(width / factorOf(drawn)).toBeGreaterThanOrEqual(1400)
			}
	})

	it("never makes the board smaller by itself", () => {
		const boardIn = (height: number, scale: number) =>
			Math.min(960, ((height / scale - 264) * 692) / 616) * scale

		for (let height = 720; height <= 2160; height += 10) {
			const drawn = factorOf(drawnStep({ choice: "auto", matches: windowOf(3840, height) }))

			expect(boardIn(height, drawn)).toBeGreaterThanOrEqual(boardIn(height, 1) - 1)
		}
	})
})

describe("the size a browser keeps", () => {
	it("starts on auto, and keeps what the player chooses", () =>
		Effect.gen(function* () {
			const first = yield* readScale

			expect(first).toBe("auto")
			yield* saveScale("1.5")
			const kept = yield* readScale

			expect(kept).toBe("1.5")
		}).pipe(inBrowser))

	it.each(["large", '"3"', "1.5"])("falls back to auto from %s", text =>
		Effect.gen(function* () {
			const kvs = yield* KeyValueStore.KeyValueStore

			yield* kvs.set("settle:scale", text)
			const fallen: ScaleChoice = yield* readScale

			expect(fallen).toBe("auto")
		}).pipe(inBrowser),
	)
})
