import type { AudioPreferences } from "@/frontend/audio/audio-preferences"
import { useHotkey } from "@tanstack/react-hotkeys"
import { useEffect, useMemo, type ReactNode } from "react"
import { AudioContext, type AudioContextValue } from "@/frontend/audio/audio-context"
import { audioManager } from "@/frontend/audio/audio-manager"
import {
	playNextDiceRoll,
	playSound,
	playTimerEnding,
	preloadAllSfx,
	resetSfxSession,
	stopTimerEnding,
} from "@/frontend/audio/sfx-manager"
import { useAudioPreferences } from "@/frontend/audio/use-audio-preferences"
import { useRoomAudioDrivers } from "@/frontend/hooks/use-room-audio-drivers"

function RoomAudioDrivers(): null {
	useRoomAudioDrivers()
	return null
}

export function AudioProvider({ children }: { children: ReactNode }) {
	const { preferences, setMasterMuted, setMasterVolume, setSfxVolume, setMusicVolume } =
		useAudioPreferences()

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

	useHotkey("M", () => setMasterMuted(!preferences.masterMuted))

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
