import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { describe, expect, it } from "vite-plus/test"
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
