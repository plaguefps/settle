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
import { gainOf, isAudible, readSound, saveSound, SoundSettings } from "./settings"

type AudioPlayerService = {
	readonly play: (sound: SoundId) => Effect.Effect<void>
	readonly stop: (sound: SoundId) => Effect.Effect<void>
	/** Plays by `settings` from now on, and keeps them. */
	readonly setSound: (settings: SoundSettings) => Effect.Effect<void>
}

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

/** Sets how loud the player is, and persists it. */
export class SetSound extends Command.Service<SetSound>()("audio/SetSound", {
	args: { settings: SoundSettings },
}) {}

/** Plays one short sound at the new volume. While it still changes, only the last is heard. */
export class TryVolume extends Command.Service<TryVolume>()("audio/TryVolume", {
	mode: "switch",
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

export const setSoundLayer = SetSound.toLayer(
	AudioPlayer.pipe(
		Effect.service,
		Effect.map(
			player =>
				({ settings }) =>
					player.setSound(settings).pipe(Effect.as(Component.noop)),
		),
	),
)

/** How long the volume must stand before it is heard, longer than a held key takes to repeat. */
const settled = "120 millis"

export const tryVolumeLayer = TryVolume.toLayer(
	AudioPlayer.pipe(
		Effect.service,
		Effect.map(
			player => () =>
				Effect.sleep(settled).pipe(
					Effect.andThen(player.play("trade-proposed")),
					Effect.as(Component.noop),
				),
		),
	),
)

/** All audio Command implementations, requiring {@link AudioPlayer}. */
export const audioCommands = Layer.mergeAll(
	playSoundsLayer,
	stopSoundLayer,
	setSoundLayer,
	tryVolumeLayer,
)

/**
 * Tells an iPhone what the game's sound is. As `playback` it is heard with the
 * phone on silent, as a video's is, but stops music from another app. So a
 * silent game asks for `ambient`, which leaves that music alone. Only Safari
 * has an audio session.
 */
const declareSession = (settings: SoundSettings) => {
	const { navigator } = globalThis

	if (!Predicate.hasProperty(navigator, "audioSession")) return
	const { audioSession } = navigator

	if (Predicate.hasProperty(audioSession, "type"))
		audioSession.type = isAudible(settings) ? "playback" : "ambient"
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

/** The time constant of a change of volume, in seconds. */
const ramp = 0.015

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

		let settings = yield* readSound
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
					declareSession(settings)

					const context = new Ctor.value()
					const gain = context.createGain()

					gain.gain.value = gainOf(settings)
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

		// A sound that loads only when it is due is late the first time. The cards' tick comes first, as
		// the cards land close together.
		yield* Deferred.await(unlocked).pipe(
			Effect.flatMap(context =>
				Effect.forEach(
					["card-landed", ...SoundId.literals] as const,
					sound => loadBuffer(context, soundCatalog[sound].src),
					{ concurrency: 4, discard: true },
				),
			),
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
				if (!isAudible(settings) || closed) return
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

				if (!isAudible(settings) || closed || !isRunning(context)) return
				const spec = soundCatalog[sound]
				const buffer = yield* loadBuffer(context, spec.src)

				if (!isAudible(settings) || closed || Option.isNone(buffer)) return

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

		const setSound = (next: SoundSettings): Effect.Effect<void> =>
			Effect.sync(() => {
				settings = next
				Option.map(audio, ({ context, gain }) => {
					declareSession(next)
					// A jump would click in a sound that is playing.
					gain.gain.setTargetAtTime(gainOf(next), context.currentTime, ramp)
				})
			}).pipe(
				Effect.andThen(saveSound(next)),
				Effect.provideService(KeyValueStore.KeyValueStore, kvs),
			)

		return { play, stop, setSound }
	}),
)

/** One call observed by {@link recordingAudioLayer}. */
export type AudioEvent =
	| { readonly kind: "play"; readonly sound: SoundId }
	| { readonly kind: "stop"; readonly sound: SoundId }
	| { readonly kind: "sound"; readonly settings: SoundSettings }

/** No-op audio player for tests that do not inspect audio events. */
export const silentAudioLayer: Layer.Layer<AudioPlayer> = Layer.succeed(AudioPlayer, {
	play: () => Effect.void,
	stop: () => Effect.void,
	setSound: () => Effect.void,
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
		setSound: settings =>
			Effect.sync(() => {
				events.push({ kind: "sound", settings })
			}),
	})
