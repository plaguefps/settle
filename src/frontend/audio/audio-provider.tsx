import { useHotkey } from "@tanstack/react-hotkeys"
import { useCallback, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react"
import { AudioContext, type AudioContextValue } from "@/frontend/audio/audio-context"
import { audioManager } from "@/frontend/audio/audio-manager"
import {
	DEFAULT_AUDIO_PREFERENCES,
	type AudioPreferences,
} from "@/frontend/audio/audio-preferences"
import {
	playNextDiceRoll,
	playSound,
	playTimerEnding,
	preloadAllSfx,
	resetSfxSession,
	stopTimerEnding,
} from "@/frontend/audio/sfx-manager"
import { useRoomAudioDrivers } from "@/frontend/hooks/use-room-audio-drivers"

function RoomAudioDrivers(): null {
	useRoomAudioDrivers()
	return null
}

export function AudioProvider({ children }: { children: ReactNode }) {
	const preferences = useSyncExternalStore(
		listener => audioManager.subscribe(listener),
		() => audioManager.getPreferences(),
		() => DEFAULT_AUDIO_PREFERENCES,
	)

	useEffect(() => {
		preloadAllSfx()

		const unlock = () => {
			audioManager.unlock()
		}

		window.addEventListener("pointerdown", unlock, { once: true })
		window.addEventListener("keydown", unlock, { once: true })

		return () => {
			window.removeEventListener("pointerdown", unlock)
			window.removeEventListener("keydown", unlock)
			resetSfxSession()
			audioManager.resetSession()
		}
	}, [])

	const setMasterMuted = useCallback((muted: boolean) => {
		audioManager.unlock()
		audioManager.setMasterMuted(muted)
	}, [])

	useHotkey("M", () => setMasterMuted(!preferences.masterMuted))

	const setMasterVolume = useCallback((volume: number) => {
		audioManager.setMasterVolume(volume)
	}, [])

	const setSfxVolume = useCallback((volume: number) => {
		audioManager.setSfxVolume(volume)
	}, [])

	const setMusicVolume = useCallback((volume: number) => {
		audioManager.setMusicVolume(volume)
	}, [])

	const preferencesSnapshot = useMemo(
		() => ({ ...preferences }) satisfies Readonly<AudioPreferences>,
		[preferences],
	)

	const value = useMemo<AudioContextValue>(
		() => ({
			playSound,
			playNextDiceRoll,
			playTimerEnding,
			stopTimerEnding,
			setMasterMuted,
			setMasterVolume,
			setSfxVolume,
			setMusicVolume,
			preferences: preferencesSnapshot,
		}),
		[preferencesSnapshot, setMasterMuted, setMasterVolume, setMusicVolume, setSfxVolume],
	)

	return (
		<AudioContext.Provider value={value}>
			<RoomAudioDrivers />
			{children}
		</AudioContext.Provider>
	)
}

export { useAudio } from "@/frontend/audio/audio-context"
