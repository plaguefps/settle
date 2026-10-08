import { describe, expect } from "bun:test"
import { Option } from "effect"
import * as S from "effect/Schema"
import {
	areDialogAudioPreferencesAtDefault,
	AudioPreferencesSchema,
	DEFAULT_AUDIO_PREFERENCES,
	decodeAudioPreferencesFromJsonString,
	normalizeAudioPreferences,
	saveAudioPreferences,
	volumeFromSlider,
} from "@/frontend/audio/audio-preferences"
import { test } from "../../alchemy-test"

describe("AudioPreferencesSchema", () => {
	test("decodes a full stored JSON string", () => {
		const decoded = decodeAudioPreferencesFromJsonString(
			JSON.stringify({
				masterVolume: 0.75,
				sfxVolume: 0.5,
				musicVolume: 0.25,
				masterMuted: true,
			}),
		)

		expect(Option.getOrNull(decoded)).toEqual({
			masterVolume: 0.75,
			sfxVolume: 0.5,
			musicVolume: 0.25,
			masterMuted: true,
		})
	})

	test("fills missing fields from defaults", () => {
		const decoded = decodeAudioPreferencesFromJsonString(JSON.stringify({ sfxVolume: 0.6 }))

		expect(Option.getOrNull(decoded)).toEqual({
			masterVolume: DEFAULT_AUDIO_PREFERENCES.masterVolume,
			sfxVolume: 0.6,
			musicVolume: DEFAULT_AUDIO_PREFERENCES.musicVolume,
			masterMuted: DEFAULT_AUDIO_PREFERENCES.masterMuted,
		})
	})

	test("rejects out-of-range volumes", () => {
		expect(
			Option.isNone(decodeAudioPreferencesFromJsonString(JSON.stringify({ masterVolume: 1.5 }))),
		).toBe(true)
	})

	test("rejects invalid JSON strings", () => {
		expect(Option.isNone(decodeAudioPreferencesFromJsonString('{"masterVolume":'))).toBe(true)
	})

	test("rejects non-object JSON payloads", () => {
		expect(Option.isNone(decodeAudioPreferencesFromJsonString(JSON.stringify("nope")))).toBe(true)
	})

	test("encodes validated preferences as a JSON string", () => {
		const prefs = AudioPreferencesSchema.make({
			masterVolume: 0.6,
			sfxVolume: 1,
			musicVolume: 0.4,
			masterMuted: false,
		})

		expect(S.encodeSync(S.fromJsonString(AudioPreferencesSchema))(prefs)).toBe(
			JSON.stringify({
				masterVolume: 0.6,
				sfxVolume: 1,
				musicVolume: 0.4,
				masterMuted: false,
			}),
		)
	})

	test("normalizeAudioPreferences clamps out-of-range volumes", () => {
		expect(
			normalizeAudioPreferences(DEFAULT_AUDIO_PREFERENCES, {
				masterVolume: 1.5,
				sfxVolume: -0.2,
				musicVolume: 0.4,
			}),
		).toEqual({
			masterVolume: 1,
			sfxVolume: 0,
			musicVolume: 0.4,
			masterMuted: false,
		})
	})

	test("areDialogAudioPreferencesAtDefault only checks dialog-visible volumes", () => {
		expect(
			areDialogAudioPreferencesAtDefault({
				masterVolume: 1,
				sfxVolume: 0.8,
				musicVolume: 0.2,
				masterMuted: true,
			}),
		).toBe(true)
		expect(
			areDialogAudioPreferencesAtDefault({
				masterVolume: 0.5,
				sfxVolume: 0.8,
				musicVolume: 0.5,
				masterMuted: false,
			}),
		).toBe(false)
	})

	test("volumeFromSlider converts slider values to 0-1 volumes", () => {
		expect(volumeFromSlider(50)).toBe(0.5)
		expect(volumeFromSlider([75])).toBe(0.75)
		expect(volumeFromSlider(undefined)).toBe(0)
	})

	test("saveAudioPreferences persists normalized preferences", () => {
		const storage = new Map<string, string>()
		const original = globalThis.localStorage
		globalThis.localStorage = {
			getItem: key => storage.get(key) ?? null,
			setItem: (key, value) => {
				storage.set(key, value)
			},
		} as Storage

		try {
			saveAudioPreferences(
				normalizeAudioPreferences(DEFAULT_AUDIO_PREFERENCES, {
					masterVolume: 2,
					sfxVolume: 0.5,
					musicVolume: 0.5,
					masterMuted: true,
				}),
			)

			const decoded = decodeAudioPreferencesFromJsonString(storage.get("settle:audio-preferences")!)
			expect(Option.getOrNull(decoded)).toEqual({
				masterVolume: 1,
				sfxVolume: 0.5,
				musicVolume: 0.5,
				masterMuted: true,
			})
		} finally {
			globalThis.localStorage = original
		}
	})
})
