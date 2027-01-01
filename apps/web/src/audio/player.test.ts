import { Deferred, Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import { AudioPlayer, browserAudioLayer } from "./player"
import { readSound, standardSound } from "./settings"

const stored = Layer.mergeAll(FetchHttpClient.layer, KeyValueStore.layerMemory)

/** Runs `body` with a browser that keeps nothing yet. */
const inBrowser = <A, E>(
	body: Effect.Effect<A, E, AudioPlayer | KeyValueStore.KeyValueStore>,
): Promise<A> =>
	body.pipe(Effect.provide(browserAudioLayer.pipe(Layer.provideMerge(stored))), Effect.runPromise)

describe("the sound settings a browser keeps", () => {
	it("starts at 80%, and keeps what the player sets", () =>
		Effect.gen(function* () {
			const player = yield* AudioPlayer

			const first = yield* readSound

			expect(first).toEqual({ volume: 80, muted: false })

			yield* player.setSound({ volume: 30, muted: true })
			const kept = yield* readSound

			expect(kept).toEqual({ volume: 30, muted: true })
		}).pipe(inBrowser))

	it("leaves a player muted who had muted the first version, until they choose again", () =>
		Effect.gen(function* () {
			const kvs = yield* KeyValueStore.KeyValueStore
			const player = yield* AudioPlayer

			yield* kvs.set("settle:muted", "true")
			const before = yield* readSound

			expect(before).toEqual({ volume: 80, muted: true })

			yield* player.setSound({ volume: 80, muted: false })
			const after = yield* readSound

			expect(after).toEqual({ volume: 80, muted: false })
		}).pipe(inBrowser))

	it.each(["loud", "80", '{"volume":85,"muted":false}', '{"volume":200,"muted":false}'])(
		"falls back to the standard ones from %s",
		text =>
			Effect.gen(function* () {
				const kvs = yield* KeyValueStore.KeyValueStore

				yield* kvs.set("settle:sound", text)
				yield* kvs.set("settle:muted", "not-a-boolean")

				const fallen = yield* readSound

				expect(fallen).toEqual(standardSound)
			}).pipe(inBrowser),
	)
})

/** A phone's audio: it starts only while the user acts, and until then `resume` never answers. */
const phone = () => {
	const gains: Array<{ value: number }> = []
	const levels: Array<number> = []

	const state = { acting: false }
	const window = new EventTarget()
	const audioSession = { type: "auto" }

	class PhoneAudio {
		state = "suspended"
		currentTime = 0
		destination = { level: () => 1 }
		private readonly waiting: Array<Deferred.Deferred<void>> = []

		createGain() {
			const gain = {
				value: 1,
				setTargetAtTime(value: number) {
					gain.value = value
				},
			}

			let output = this.destination

			gains.push(gain)

			return {
				gain,
				connect(target: typeof output) {
					output = target
				},
				level: () => gain.value * output.level(),
			}
		}

		createBufferSource() {
			let output = this.destination

			return {
				connect(target: typeof output) {
					output = target

					return target
				},
				addEventListener: () => {},
				stop: () => {},
				start: () => {
					levels.push(output.level())
				},
			}
		}

		decodeAudioData() {
			return Promise.resolve({})
		}

		close() {
			return Promise.resolve()
		}

		resume() {
			const answer = Deferred.makeUnsafe<void>()

			this.waiting.push(answer)

			if (state.acting) {
				this.state = "running"

				for (const waiting of this.waiting) Deferred.doneUnsafe(waiting, Effect.void)
			}

			return Deferred.await(answer).pipe(Effect.runPromise)
		}
	}

	vi.stubGlobal("window", window)
	vi.stubGlobal("navigator", { audioSession })
	// The sounds have paths, which a page completes with its own address.
	vi.stubGlobal("location", new URL("http://localhost/"))
	vi.stubGlobal("AudioContext", PhoneAudio)

	return {
		started: () => levels.length,
		session: () => audioSession.type,
		/** What the sounds are multiplied by. */
		gain: () => gains.at(0)?.value,
		levels,
		/** A finger's press is not yet the user's act. Lifting it is. */
		tap: Effect.sync(() => {
			window.dispatchEvent(new Event("pointerdown"))
			state.acting = true
			window.dispatchEvent(new Event("touchend"))
			state.acting = false
		}),
	}
}

const anySound = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make(request =>
		Effect.succeed(HttpClientResponse.fromWeb(request, new Response(new ArrayBuffer(8)))),
	),
)

describe("audio on a phone", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("starts with the first tap, and drops the sounds whose moment passed before it", () => {
		const { started, tap } = phone()

		return Effect.gen(function* () {
			const player = yield* AudioPlayer

			yield* player.play("your-turn")
			expect(started()).toBe(0)

			yield* tap
			yield* Effect.sleep("20 millis")
			expect(started()).toBe(0)

			yield* player.play("your-turn")
			expect(started()).toBe(1)
		}).pipe(
			Effect.provide(
				browserAudioLayer.pipe(Layer.provide(Layer.mergeAll(anySound, KeyValueStore.layerMemory))),
			),
			Effect.runPromise,
		)
	})

	it("applies each sound's level independently before the master volume", () => {
		const { levels, tap } = phone()

		return Effect.gen(function* () {
			const player = yield* AudioPlayer

			yield* tap
			yield* player.setSound({ volume: 50, muted: false })

			const mix = [
				["your-turn", -4],
				["achievement-earned", -3],
				["dice-roll", -2],
				["timer-ending", -2],
				["trade-completed", 2],
				["road-built", 3],
				["card-landed", 3],
				["robber", -16],
				["move-robber", 0],
			] as const

			for (const [sound, db] of mix) {
				yield* player.play(sound)
				expect(levels.at(-1), sound).toBeCloseTo(0.25 * 10 ** (db / 20), 5)
			}

			expect(levels).toHaveLength(mix.length)
		}).pipe(
			Effect.provide(
				browserAudioLayer.pipe(Layer.provide(Layer.mergeAll(anySound, KeyValueStore.layerMemory))),
			),
			Effect.runPromise,
		)
	})

	it("is heard with the phone on silent, and leaves another app's music alone while silent", () => {
		const { session, tap } = phone()

		return Effect.gen(function* () {
			const player = yield* AudioPlayer

			yield* tap
			expect(session()).toBe("playback")

			yield* player.setSound({ volume: 80, muted: true })
			expect(session()).toBe("ambient")

			yield* player.setSound({ volume: 80, muted: false })
			expect(session()).toBe("playback")

			yield* player.setSound({ volume: 0, muted: false })
			expect(session()).toBe("ambient")
		}).pipe(
			Effect.provide(
				browserAudioLayer.pipe(Layer.provide(Layer.mergeAll(anySound, KeyValueStore.layerMemory))),
			),
			Effect.runPromise,
		)
	})

	it("plays at the volume the player set, and nothing while there is nothing to hear", () => {
		const { gain, started, tap } = phone()

		return Effect.gen(function* () {
			const player = yield* AudioPlayer

			yield* tap
			expect(gain()).toBeCloseTo(0.64)

			yield* player.setSound({ volume: 50, muted: false })
			expect(gain()).toBeCloseTo(0.25)

			yield* player.play("your-turn")
			expect(started()).toBe(1)

			for (const settings of [
				{ volume: 50, muted: true },
				{ volume: 0, muted: false },
			]) {
				yield* player.setSound(settings)
				yield* player.play("your-turn")
				expect(gain()).toBe(0)
				expect(started()).toBe(1)
			}
		}).pipe(
			Effect.provide(
				browserAudioLayer.pipe(Layer.provide(Layer.mergeAll(anySound, KeyValueStore.layerMemory))),
			),
			Effect.runPromise,
		)
	})
})
