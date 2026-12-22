import { Deferred, Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import { AudioPlayer, browserAudioLayer, readMuted } from "./player"

describe("audio mute persistence", () => {
	it("defaults to unmuted, persists Schema-encoded booleans, and falls back on malformed values", () =>
		Effect.gen(function* () {
			const kvs = yield* KeyValueStore.KeyValueStore
			const player = yield* AudioPlayer

			const initial = yield* readMuted

			expect(initial).toBe(false)

			yield* player.setMuted(true)
			const afterMute = yield* readMuted
			const rawMuted = yield* kvs.get("settle:muted")

			expect(afterMute).toBe(true)
			expect(rawMuted).toBe("true")

			yield* player.setMuted(false)
			const afterUnmute = yield* readMuted
			const rawUnmuted = yield* kvs.get("settle:muted")

			expect(afterUnmute).toBe(false)
			expect(rawUnmuted).toBe("false")

			yield* kvs.set("settle:muted", "not-a-boolean")
			const afterMalformed = yield* readMuted

			expect(afterMalformed).toBe(false)
		}).pipe(
			Effect.provide(
				browserAudioLayer.pipe(
					Layer.provideMerge(Layer.mergeAll(FetchHttpClient.layer, KeyValueStore.layerMemory)),
				),
			),
			Effect.runPromise,
		))
})

/** A phone's audio: it starts only while the user acts, and until then `resume` never answers. */
const phone = () => {
	const state = { acting: false, started: 0 }
	const window = new EventTarget()
	const audioSession = { type: "auto" }

	class PhoneAudio {
		state = "suspended"
		currentTime = 0
		destination = {}
		private readonly waiting: Array<Deferred.Deferred<void>> = []

		createGain() {
			return { gain: { value: 1 }, connect: () => {} }
		}

		createBufferSource() {
			return {
				connect: () => {},
				addEventListener: () => {},
				stop: () => {},
				start: () => {
					state.started += 1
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
		started: () => state.started,
		session: () => audioSession.type,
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

	it("is heard with the phone on silent, and leaves another app's music alone while muted", () => {
		const { session, tap } = phone()

		return Effect.gen(function* () {
			const player = yield* AudioPlayer

			yield* tap
			expect(session()).toBe("playback")

			yield* player.setMuted(true)
			expect(session()).toBe("ambient")

			yield* player.setMuted(false)
			expect(session()).toBe("playback")
		}).pipe(
			Effect.provide(
				browserAudioLayer.pipe(Layer.provide(Layer.mergeAll(anySound, KeyValueStore.layerMemory))),
			),
			Effect.runPromise,
		)
	})
})
