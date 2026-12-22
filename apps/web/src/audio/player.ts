import {
	Array,
	Context,
	Deferred,
	Effect,
	Layer,
	Option,
	Predicate,
	Random,
	Result,
	Schema,
} from "effect"
import { HttpClient } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { Command, Component } from "effect/ui"
import { soundCatalog, SoundId, type SpriteSlice } from "./catalog"

type AudioPlayerService = {
	readonly play: (sound: SoundId) => Effect.Effect<void>
	readonly stop: (sound: SoundId) => Effect.Effect<void>
	readonly setMuted: (muted: boolean) => Effect.Effect<void>
}

const mutedStorageKey = "settle:muted"

const mutedStore = (kvs: KeyValueStore.KeyValueStore) =>
	KeyValueStore.toSchemaStore(kvs, Schema.Boolean)

/** Reads the persisted mute preference through `KeyValueStore` using `Schema.Boolean`, defaulting to unmuted on any failure. */
export const readMuted: Effect.Effect<boolean, never, KeyValueStore.KeyValueStore> =
	KeyValueStore.KeyValueStore.pipe(
		Effect.service,
		Effect.flatMap(kvs => mutedStore(kvs).get(mutedStorageKey)),
		Effect.map(Option.getOrElse(() => false)),
		Effect.orElseSucceed(() => false),
	)

/** Browser-facing audio playback service. */
export class AudioPlayer extends Context.Service<AudioPlayer, AudioPlayerService>()(
	"@settle/web/audio/player/AudioPlayer",
) {}

/** Plays one or more sound cues in order. */
export class PlaySounds extends Command.Service<PlaySounds>()("audio/PlaySounds", {
	args: { sounds: Schema.Array(SoundId) },
}) {}

/** Stops every currently playing instance of `sound`. */
export class StopSound extends Command.Service<StopSound>()("audio/StopSound", {
	args: { sound: SoundId },
}) {}

/** Updates the player's mute state and persists it. */
export class SetMuted extends Command.Service<SetMuted>()("audio/SetMuted", {
	args: { muted: Schema.Boolean },
}) {}

export const playSoundsLayer = PlaySounds.toLayer(
	AudioPlayer.pipe(
		Effect.service,
		Effect.map(
			player =>
				({ sounds }) =>
					Effect.forEach(sounds, player.play, { concurrency: 1, discard: true }).pipe(
						Effect.as(Component.noop),
					),
		),
	),
)

export const stopSoundLayer = StopSound.toLayer(
	AudioPlayer.pipe(
		Effect.service,
		Effect.map(
			player =>
				({ sound }) =>
					player.stop(sound).pipe(Effect.as(Component.noop)),
		),
	),
)

export const setMutedLayer = SetMuted.toLayer(
	AudioPlayer.pipe(
		Effect.service,
		Effect.map(
			player =>
				({ muted }) =>
					player.setMuted(muted).pipe(Effect.as(Component.noop)),
		),
	),
)

/** All audio Command implementations, requiring {@link AudioPlayer}. */
export const audioCommands = Layer.mergeAll(playSoundsLayer, stopSoundLayer, setMutedLayer)

/**
 * Tells an iPhone what the game's sound is. As `playback` it is heard with the
 * phone on silent, as a video's is, but stops music from another app. So a
 * muted game asks for `ambient`, which leaves that music alone. Only Safari
 * has an audio session.
 */
const declareSession = (muted: boolean) => {
	const { navigator } = globalThis

	if (!Predicate.hasProperty(navigator, "audioSession")) return
	const { audioSession } = navigator

	if (Predicate.hasProperty(audioSession, "type"))
		audioSession.type = muted ? "ambient" : "playback"
}

/** Read through a function, since awaiting `resume` changes it. */
const isRunning = ({ state }: AudioContext) => state === "running"

type AudioNodes = {
	readonly context: AudioContext
	readonly gain: GainNode
}

/**
 * What may start audio. A browser takes a mouse's `pointerdown` as the user's
 * act, but a finger's only once it lifts, so `touchend` and `click` are here too.
 */
const gestures = ["pointerdown", "touchend", "click", "keydown"] as const

/** How long a sound waits for audio to start. After that its moment has passed. */
const patience = "300 millis"

/**
 * Web Audio API implementation of {@link AudioPlayer}.
 * Lazily initializes and unlocks `AudioContext` on user gesture or first play,
 * caches decoded buffers, deduplicates concurrent fetches, tracks active nodes
 * per sound for immediate stopping, and swallows all browser audio errors.
 */
export const browserAudioLayer: Layer.Layer<
	AudioPlayer,
	never,
	HttpClient.HttpClient | KeyValueStore.KeyValueStore
> = Layer.effect(
	AudioPlayer,
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		const kvs = yield* KeyValueStore.KeyValueStore
		const store = mutedStore(kvs)

		let muted = yield* store.get(mutedStorageKey).pipe(
			Effect.map(Option.getOrElse(() => false)),
			Effect.orElseSucceed(() => false),
		)

		let closed = false
		let audio: Option.Option<AudioNodes> = Option.none()
		const buffers = new Map<string, AudioBuffer>()
		const loading = new Map<string, Deferred.Deferred<Option.Option<AudioBuffer>>>()
		const active = new Map<SoundId, Set<AudioBufferSourceNode>>()
		const lastSlice = new Map<SoundId, number>()

		const ensureContext = (): Option.Option<AudioNodes> => {
			if (closed) return Option.none()

			if (Option.isSome(audio)) return audio

			const Ctor = Option.fromNullishOr(globalThis.AudioContext)

			if (Option.isNone(Ctor)) return Option.none()

			return Result.match(
				Result.try(() => {
					declareSession(muted)

					const context = new Ctor.value()
					const gain = context.createGain()

					gain.gain.value = muted ? 0 : 1
					gain.connect(context.destination)

					return { context, gain }
				}),
				{
					onFailure: () => Option.none(),
					onSuccess: nodes => {
						audio = Option.some(nodes)

						return audio
					},
				},
			)
		}

		const unlocked = Deferred.makeUnsafe<AudioContext>()

		const unlock = () => {
			Option.map(ensureContext(), ({ context }) => {
				Deferred.doneUnsafe(unlocked, Effect.succeed(context))

				// A phone also interrupts audio for a call or another app, and the next gesture brings it back.
				if (context.state !== "running" && context.state !== "closed")
					void context.resume().then(
						() => true,
						() => false,
					)
			})
		}

		yield* Effect.acquireRelease(
			Effect.sync(() => {
				Option.map(Option.fromNullishOr(globalThis.window), win => {
					for (const gesture of gestures)
						win.addEventListener(gesture, unlock, { passive: true, capture: true })
				})
			}),
			() =>
				Effect.sync(() => {
					closed = true
					Option.map(Option.fromNullishOr(globalThis.window), win => {
						for (const gesture of gestures)
							win.removeEventListener(gesture, unlock, { capture: true })
					})

					for (const sources of active.values())
						for (const source of sources) Result.try(() => source.stop())

					active.clear()
					Option.map(audio, ({ context }) => {
						void context.close().then(
							() => true,
							() => false,
						)
					})
					audio = Option.none()
				}),
		)

		const loadBuffer = (
			context: AudioContext,
			src: string,
		): Effect.Effect<Option.Option<AudioBuffer>> =>
			Effect.gen(function* () {
				const cached = Option.fromUndefinedOr(buffers.get(src))

				if (Option.isSome(cached)) return cached

				const existing = Option.fromUndefinedOr(loading.get(src))

				if (Option.isSome(existing)) return yield* Deferred.await(existing.value)

				const deferred = yield* Deferred.make<Option.Option<AudioBuffer>>()

				loading.set(src, deferred)

				const decoded = yield* http.get(src).pipe(
					Effect.filterOrFail(response => response.status >= 200 && response.status < 300),
					Effect.flatMap(response => response.arrayBuffer),
					Effect.flatMap(data => Effect.tryPromise(() => context.decodeAudioData(data))),
					Effect.asSome,
					Effect.orElseSucceed(() => Option.none<AudioBuffer>()),
					Effect.onInterrupt(() =>
						Effect.sync(() => {
							loading.delete(src)
						}).pipe(Effect.andThen(Deferred.succeed(deferred, Option.none()))),
					),
				)

				if (Option.isSome(decoded)) buffers.set(src, decoded.value)
				loading.delete(src)
				yield* Deferred.succeed(deferred, decoded)

				return decoded
			})

		// The first cards land close together, so their tick is ready before they do.
		yield* Deferred.await(unlocked).pipe(
			Effect.flatMap(context => loadBuffer(context, soundCatalog["card-landed"].src)),
			Effect.forkScoped,
		)

		const pickSlice = (sound: SoundId, slices: ReadonlyArray<SpriteSlice>) =>
			Effect.gen(function* () {
				const count = slices.length

				if (count <= 1) return Array.get(slices, 0)
				const previous = Option.fromUndefinedOr(lastSlice.get(sound))

				const picked = yield* Random.nextIntBetween(
					0,
					Option.isSome(previous) ? count - 1 : count,
					{
						halfOpen: true,
					},
				)

				const index = Option.match(previous, {
					onNone: () => picked,
					onSome: prev => (picked >= prev ? picked + 1 : picked),
				})

				lastSlice.set(sound, index)

				return Array.get(slices, index)
			})

		const play = (sound: SoundId): Effect.Effect<void> =>
			Effect.gen(function* () {
				if (muted || closed) return
				const nodes = ensureContext()

				if (Option.isNone(nodes)) return
				const { context, gain } = nodes.value
				const { after } = soundCatalog[sound]
				const due = context.currentTime + after / 1000

				// Before the first gesture `resume` may never answer, and its sounds would then all play at once.
				if (context.state !== "running")
					yield* Effect.tryPromise(() => context.resume()).pipe(
						Effect.timeout(patience),
						Effect.ignore,
					)

				if (muted || closed || !isRunning(context)) return
				const spec = soundCatalog[sound]
				const buffer = yield* loadBuffer(context, spec.src)

				if (muted || closed || Option.isNone(buffer)) return

				const slice =
					spec.kind === "sprite" ? yield* pickSlice(sound, spec.slices) : Option.none<SpriteSlice>()

				if (spec.kind === "sprite" && Option.isNone(slice)) return

				yield* Effect.try(() => {
					const source = context.createBufferSource()

					source.buffer = buffer.value
					source.connect(gain)

					const group = Option.getOrElse(Option.fromUndefinedOr(active.get(sound)), () => {
						const next = new Set<AudioBufferSourceNode>()

						active.set(sound, next)

						return next
					})

					group.add(source)
					source.addEventListener("ended", () => {
						group.delete(source)
					})

					// A sound that took long to load is heard at once.
					if (Option.isSome(slice)) source.start(due, slice.value.start, slice.value.duration)
					else source.start(due)
				}).pipe(Effect.ignore)
			})

		const stop = (sound: SoundId): Effect.Effect<void> =>
			Effect.sync(() => {
				Option.map(Option.fromUndefinedOr(active.get(sound)), group => {
					for (const source of group) Result.try(() => source.stop())
					group.clear()
				})
			})

		const setMuted = (nextMuted: boolean): Effect.Effect<void> =>
			Effect.sync(() => {
				muted = nextMuted
				Option.map(audio, ({ gain }) => {
					declareSession(nextMuted)
					gain.gain.value = nextMuted ? 0 : 1
				})
			}).pipe(Effect.andThen(store.set(mutedStorageKey, nextMuted).pipe(Effect.ignore)))

		return { play, stop, setMuted }
	}),
)

/** One call observed by {@link recordingAudioLayer}. */
export type AudioEvent =
	| { readonly kind: "play"; readonly sound: SoundId }
	| { readonly kind: "stop"; readonly sound: SoundId }
	| { readonly kind: "mute"; readonly muted: boolean }

/** No-op audio player for tests that do not inspect audio events. */
export const silentAudioLayer: Layer.Layer<AudioPlayer> = Layer.succeed(AudioPlayer, {
	play: () => Effect.void,
	stop: () => Effect.void,
	setMuted: () => Effect.void,
})

/** Records every audio call into `events` in order, for play tests. */
export const recordingAudioLayer = (events: Array<AudioEvent>): Layer.Layer<AudioPlayer> =>
	Layer.succeed(AudioPlayer, {
		play: sound =>
			Effect.sync(() => {
				events.push({ kind: "play", sound })
			}),
		stop: sound =>
			Effect.sync(() => {
				events.push({ kind: "stop", sound })
			}),
		setMuted: muted =>
			Effect.sync(() => {
				events.push({ kind: "mute", muted })
			}),
	})
