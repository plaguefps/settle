import { Howl, Howler } from "howler"
import {
	DEFAULT_AUDIO_PREFERENCES,
	loadAudioPreferences,
	normalizeAudioPreferences,
	saveAudioPreferences,
	type AudioPreferences,
	type AudioPreferencesPatch,
} from "@/frontend/audio/audio-preferences"

/** SFX bus is active; `music` is reserved for future background music (no Howls yet). */
export type AudioBus = "sfx" | "music"

type RegisteredHowl = {
	howl: Howl
	bus: AudioBus
	perAssetVolume: number
}

type PreferencesListener = () => void

export class AudioManager {
	private preferences: AudioPreferences = { ...DEFAULT_AUDIO_PREFERENCES }
	private registered = new Set<RegisteredHowl>()
	private listeners = new Set<PreferencesListener>()
	private unlocked = false

	constructor() {
		this.preferences = loadAudioPreferences()
		this.applyMasterVolume()
	}

	subscribe(listener: PreferencesListener): () => void {
		this.listeners.add(listener)
		return () => {
			this.listeners.delete(listener)
		}
	}

	isUnlocked(): boolean {
		return this.unlocked
	}

	getPreferences(): Readonly<AudioPreferences> {
		return this.preferences
	}

	setMasterVolume(volume: number): void {
		this.commitPreferences({ masterVolume: volume }, { refreshMaster: true })
	}

	setSfxVolume(volume: number): void {
		this.commitPreferences({ sfxVolume: volume })
	}

	/** Reserved for future background music; persisted but no music Howls consume it yet. */
	setMusicVolume(volume: number): void {
		this.commitPreferences({ musicVolume: volume })
	}

	setMasterMuted(muted: boolean): void {
		this.commitPreferences({ masterMuted: muted }, { refreshMaster: true })
	}

	resetMasterVolume(): void {
		this.commitPreferences(
			{ masterVolume: DEFAULT_AUDIO_PREFERENCES.masterVolume },
			{ refreshMaster: true },
		)
	}

	resetSfxVolume(): void {
		this.commitPreferences({ sfxVolume: DEFAULT_AUDIO_PREFERENCES.sfxVolume })
	}

	resetDialogAudioPreferences(): void {
		this.commitPreferences(
			{
				masterVolume: DEFAULT_AUDIO_PREFERENCES.masterVolume,
				sfxVolume: DEFAULT_AUDIO_PREFERENCES.sfxVolume,
			},
			{ refreshMaster: true },
		)
	}

	getEffectiveMasterVolume(): number {
		if (this.preferences.masterMuted) return 0
		return this.preferences.masterVolume
	}

	getBusVolume(bus: AudioBus): number {
		return bus === "sfx" ? this.preferences.sfxVolume : this.preferences.musicVolume
	}

	getHowlVolume(bus: AudioBus, perAssetVolume = 1): number {
		return this.getBusVolume(bus) * perAssetVolume
	}

	registerHowl(howl: Howl, bus: AudioBus, perAssetVolume = 1): void {
		const entry: RegisteredHowl = { howl, bus, perAssetVolume }
		this.registered.add(entry)
		howl.volume(this.getHowlVolume(bus, perAssetVolume))
	}

	unlock(): void {
		this.unlocked = true
		const ctx = Howler.ctx
		if (ctx?.state === "suspended") {
			void ctx.resume()
		}
	}

	resetSession(): void {
		this.unlocked = false
	}

	private commitPreferences(
		patch: AudioPreferencesPatch,
		{ refreshMaster = false }: { refreshMaster?: boolean } = {},
	): void {
		this.preferences = normalizeAudioPreferences(this.preferences, patch)
		saveAudioPreferences(this.preferences)
		if (refreshMaster) {
			this.applyMasterVolume()
		}
		this.reapplyAllVolumes()
		this.notify()
	}

	private notify(): void {
		for (const listener of this.listeners) {
			listener()
		}
	}

	private applyMasterVolume(): void {
		Howler.volume(this.getEffectiveMasterVolume())
	}

	private reapplyAllVolumes(): void {
		for (const { howl, bus, perAssetVolume } of this.registered) {
			howl.volume(this.getHowlVolume(bus, perAssetVolume))
		}
	}
}

export const audioManager = new AudioManager()
