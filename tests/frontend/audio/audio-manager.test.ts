import { describe, expect, mock } from "bun:test"
import { Option } from "effect"
import { beforeEach, test } from "../../alchemy-test"

const howlerVolume = mock((_volume?: number) => {})
const howlVolume = mock((_volume?: number) => {})

void mock.module("howler", () => ({
	Howl: class Howl {
		volume(volume?: number) {
			return howlVolume(volume)
		}
		play() {
			return 0
		}
		stop() {}
		unload() {}
	},
	Howler: {
		volume: howlerVolume,
		ctx: null,
	},
}))

import { Howl } from "howler"
import { AudioManager } from "@/frontend/audio/audio-manager"
import { decodeAudioPreferencesFromJsonString } from "@/frontend/audio/audio-preferences"

function mockLocalStorage(): { storage: Map<string, string>; restore: () => void } {
	const storage = new Map<string, string>()
	const original = globalThis.localStorage
	globalThis.localStorage = {
		getItem: key => storage.get(key) ?? null,
		setItem: (key, value) => {
			storage.set(key, value)
		},
	} as Storage
	return {
		storage,
		restore: () => {
			globalThis.localStorage = original
		},
	}
}

describe("AudioManager", () => {
	beforeEach(() => {
		howlerVolume.mockClear()
		howlVolume.mockClear()
	})

	test("setMasterVolume clamps and persists preferences", () => {
		const { storage, restore } = mockLocalStorage()
		try {
			const manager = new AudioManager()
			manager.setMasterVolume(2)

			expect(manager.getPreferences().masterVolume).toBe(1)
			expect(howlerVolume).toHaveBeenCalledWith(1)

			const decoded = decodeAudioPreferencesFromJsonString(storage.get("settle:audio-preferences")!)
			expect(Option.getOrNull(decoded)?.masterVolume).toBe(1)
		} finally {
			restore()
		}
	})

	test("setMasterMuted applies zero master volume", () => {
		const { restore } = mockLocalStorage()
		try {
			const manager = new AudioManager()
			manager.setMasterMuted(true)

			expect(manager.getPreferences().masterMuted).toBe(true)
			expect(howlerVolume).toHaveBeenCalledWith(0)
		} finally {
			restore()
		}
	})

	test("setSfxVolume updates registered howl bus volume", () => {
		const { restore } = mockLocalStorage()
		try {
			const manager = new AudioManager()
			const howl = new Howl({ src: ["/test.mp3"] })
			manager.registerHowl(howl, "sfx", 1)
			howlVolume.mockClear()

			manager.setSfxVolume(0.5)

			expect(manager.getPreferences().sfxVolume).toBe(0.5)
			expect(howlVolume).toHaveBeenCalledWith(0.5)
		} finally {
			restore()
		}
	})

	test("resetDialogAudioPreferences restores only dialog-visible volumes", () => {
		const { storage, restore } = mockLocalStorage()
		try {
			const manager = new AudioManager()
			manager.setMasterVolume(0.4)
			manager.setSfxVolume(0.2)
			manager.setMusicVolume(0.1)
			manager.setMasterMuted(true)

			manager.resetDialogAudioPreferences()

			expect(manager.getPreferences()).toEqual({
				masterVolume: 1,
				sfxVolume: 0.8,
				musicVolume: 0.1,
				masterMuted: true,
			})

			const decoded = decodeAudioPreferencesFromJsonString(storage.get("settle:audio-preferences")!)
			expect(Option.getOrNull(decoded)?.sfxVolume).toBe(0.8)
			expect(Option.getOrNull(decoded)?.musicVolume).toBe(0.1)
		} finally {
			restore()
		}
	})
})
