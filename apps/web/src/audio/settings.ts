import { Effect, Number, Option, Schema } from "effect"
import { KeyValueStore } from "effect/persistence"

export const volumeLimit = { minimum: 0, maximum: 100, step: 10 } as const

export const Volume = Schema.Int.check(
	Schema.isBetween(volumeLimit),
	Schema.isMultipleOf(volumeLimit.step),
)

/** How loud the sound effects are. Muting keeps the volume, to come back to. */
export const SoundSettings = Schema.Struct({ volume: Volume, muted: Schema.Boolean })

export type SoundSettings = typeof SoundSettings.Type

export const standardSound: SoundSettings = { volume: 80, muted: false }

/** The volume that is heard: none while muted. */
export const heardVolume = ({ volume, muted }: SoundSettings) => (muted ? 0 : volume)

export const isAudible = (settings: SoundSettings) => heardVolume(settings) > 0

/** An ear hears equal steps of the square as about equally far apart. */
export const gainOf = (settings: SoundSettings) =>
	(heardVolume(settings) / volumeLimit.maximum) ** 2

const within = Number.clamp(volumeLimit)

/** Setting a volume asks to hear it, so it ends a mute. */
export const setVolume = (volume: number): SoundSettings => ({
	volume: within(volume),
	muted: false,
})

/** Back to the volume from before a mute, or to the first step if that was nothing. */
export const unmuted = ({ volume }: SoundSettings) => setVolume(Math.max(volume, volumeLimit.step))

/** One step up, or back from a mute. */
export const louder = (settings: SoundSettings) =>
	settings.muted ? unmuted(settings) : setVolume(settings.volume + volumeLimit.step)

/** One step down. Nothing is quieter than muted. */
export const quieter = (settings: SoundSettings) =>
	settings.muted ? settings : setVolume(settings.volume - volumeLimit.step)

const storageKey = "settle:sound"

/** What the first version kept: only whether the game was muted. */
const mutedStorageKey = "settle:muted"

/** Reads the player's sound settings. Whatever cannot be read counts as never chosen. */
export const readSound: Effect.Effect<SoundSettings, never, KeyValueStore.KeyValueStore> =
	Effect.gen(function* () {
		const kvs = yield* KeyValueStore.KeyValueStore

		const saved = yield* KeyValueStore.toSchemaStore(kvs, SoundSettings)
			.get(storageKey)
			.pipe(Effect.orElseSucceed(() => Option.none()))

		if (Option.isSome(saved)) return saved.value

		const muted = yield* KeyValueStore.toSchemaStore(kvs, Schema.Boolean)
			.get(mutedStorageKey)
			.pipe(Effect.orElseSucceed(() => Option.none()))

		return { ...standardSound, muted: Option.getOrElse(muted, () => standardSound.muted) }
	})

export const saveSound = (settings: SoundSettings) =>
	Effect.flatMap(KeyValueStore.KeyValueStore, kvs =>
		KeyValueStore.toSchemaStore(kvs, SoundSettings).set(storageKey, settings),
	).pipe(Effect.ignore)
