import { Option } from "effect"
import * as S from "effect/Schema"

/**
 * Audio preference persistence.
 *
 * Load path is strict: invalid or out-of-range stored JSON is rejected and defaults apply.
 * Write path clamps user input via {@link normalizeAudioPreferences} before save.
 */

const VolumeSchema = S.Number.check(S.isGreaterThanOrEqualTo(0), S.isLessThanOrEqualTo(1))

/** Persisted audio volume and mute settings. */
export const AudioPreferencesSchema = S.Struct({
	masterVolume: VolumeSchema,
	sfxVolume: VolumeSchema,
	/** Reserved for future background music; no music playback is wired yet. */
	musicVolume: VolumeSchema,
	masterMuted: S.Boolean,
})

export type AudioPreferences = typeof AudioPreferencesSchema.Type

/** Partial preference update; volume fields accept any number and are clamped on normalize. */
export type AudioPreferencesPatch = {
	masterVolume?: number
	sfxVolume?: number
	musicVolume?: number
	masterMuted?: boolean
}

export const DEFAULT_AUDIO_PREFERENCES: AudioPreferences = AudioPreferencesSchema.make({
	masterVolume: 1,
	sfxVolume: 0.8,
	musicVolume: 0.5,
	masterMuted: false,
})

export function isAudioPreferenceAtDefault<K extends keyof AudioPreferences>(
	preferences: AudioPreferences,
	key: K,
): boolean {
	return preferences[key] === DEFAULT_AUDIO_PREFERENCES[key]
}

/** True when volumes exposed in the room menu dialog match defaults. */
export function areDialogAudioPreferencesAtDefault(preferences: AudioPreferences): boolean {
	return (
		isAudioPreferenceAtDefault(preferences, "masterVolume") &&
		isAudioPreferenceAtDefault(preferences, "sfxVolume")
	)
}

export function volumeToPercent(volume: number): number {
	return Math.round(volume * 100)
}

export function volumeFromSlider(value: number | readonly number[] | undefined): number {
	const raw = Array.isArray(value) ? value[0] : value
	if (raw === undefined) return 0
	return raw / 100
}

function clampVolume(volume: number): number {
	return Math.min(1, Math.max(0, volume))
}

/** Clamp volumes and validate a preference patch applied to a base snapshot. */
export function normalizeAudioPreferences(
	base: AudioPreferences,
	patch: AudioPreferencesPatch = {},
): AudioPreferences {
	return AudioPreferencesSchema.make({
		masterVolume: clampVolume(patch.masterVolume ?? base.masterVolume),
		sfxVolume: clampVolume(patch.sfxVolume ?? base.sfxVolume),
		musicVolume: clampVolume(patch.musicVolume ?? base.musicVolume),
		masterMuted: patch.masterMuted ?? base.masterMuted,
	})
}

const StoredAudioPreferencesSchema = S.Struct({
	masterVolume: S.optionalKey(VolumeSchema),
	sfxVolume: S.optionalKey(VolumeSchema),
	musicVolume: S.optionalKey(VolumeSchema),
	masterMuted: S.optionalKey(S.Boolean),
})

const StoredAudioPreferencesFromJsonStringSchema = S.UnknownFromJsonString.pipe(
	S.decodeTo(StoredAudioPreferencesSchema),
)

const AudioPreferencesFromJsonStringSchema = S.fromJsonString(AudioPreferencesSchema)

const decodeStoredAudioPreferencesFromJsonString = S.decodeUnknownOption(
	StoredAudioPreferencesFromJsonStringSchema,
)
const encodeAudioPreferencesJsonString = S.encodeSync(AudioPreferencesFromJsonStringSchema)

function audioPreferencesFromStorage(
	stored: typeof StoredAudioPreferencesSchema.Type,
): AudioPreferences {
	return AudioPreferencesSchema.make({
		masterVolume: stored.masterVolume ?? DEFAULT_AUDIO_PREFERENCES.masterVolume,
		sfxVolume: stored.sfxVolume ?? DEFAULT_AUDIO_PREFERENCES.sfxVolume,
		musicVolume: stored.musicVolume ?? DEFAULT_AUDIO_PREFERENCES.musicVolume,
		masterMuted: stored.masterMuted ?? DEFAULT_AUDIO_PREFERENCES.masterMuted,
	})
}

/** Decode a localStorage JSON string into validated preferences. */
export function decodeAudioPreferencesFromJsonString(
	json: string,
): Option.Option<AudioPreferences> {
	return Option.map(decodeStoredAudioPreferencesFromJsonString(json), audioPreferencesFromStorage)
}

const STORAGE_KEY = "settle:audio-preferences"

export function loadAudioPreferences(): AudioPreferences {
	if (typeof localStorage === "undefined") {
		return DEFAULT_AUDIO_PREFERENCES
	}

	const stored = localStorage.getItem(STORAGE_KEY)
	if (!stored) return DEFAULT_AUDIO_PREFERENCES

	return Option.getOrElse(
		decodeAudioPreferencesFromJsonString(stored),
		() => DEFAULT_AUDIO_PREFERENCES,
	)
}

/** Persists normalized preferences; callers must pass output from {@link normalizeAudioPreferences}. */
export function saveAudioPreferences(prefs: AudioPreferences): void {
	if (typeof localStorage === "undefined") return
	localStorage.setItem(STORAGE_KEY, encodeAudioPreferencesJsonString(prefs))
}
