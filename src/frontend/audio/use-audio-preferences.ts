import { useCallback, useSyncExternalStore } from "react"
import { audioManager } from "@/frontend/audio/audio-manager"
import { DEFAULT_AUDIO_PREFERENCES } from "@/frontend/audio/audio-preferences"

/** Subscribes to persisted audio preferences via the shared audio manager. */
export function useAudioPreferences() {
	const preferences = useSyncExternalStore(
		listener => audioManager.subscribe(listener),
		() => audioManager.getPreferences(),
		() => DEFAULT_AUDIO_PREFERENCES,
	)

	const setMasterMuted = useCallback((muted: boolean) => {
		audioManager.unlock()
		audioManager.setMasterMuted(muted)
	}, [])

	const setMasterVolume = useCallback((volume: number) => {
		audioManager.setMasterVolume(volume)
	}, [])

	const setSfxVolume = useCallback((volume: number) => {
		audioManager.setSfxVolume(volume)
	}, [])

	const setMusicVolume = useCallback((volume: number) => {
		audioManager.setMusicVolume(volume)
	}, [])

	const resetMasterVolume = useCallback(() => {
		audioManager.resetMasterVolume()
	}, [])

	const resetSfxVolume = useCallback(() => {
		audioManager.resetSfxVolume()
	}, [])

	const resetDialogAudioPreferences = useCallback(() => {
		audioManager.resetDialogAudioPreferences()
	}, [])

	return {
		preferences,
		setMasterMuted,
		setMasterVolume,
		setSfxVolume,
		setMusicVolume,
		resetMasterVolume,
		resetSfxVolume,
		resetDialogAudioPreferences,
	}
}
