import type { AudioPreferences } from "@/frontend/audio/audio-preferences"
import type { SoundId } from "@/shared/lib/game-sound-assets"
import { createContext, useContext } from "react"

export type AudioContextValue = {
	playSound: (id: SoundId) => void
	playNextDiceRoll: () => void
	playTimerEnding: () => void
	stopTimerEnding: () => void
	setMasterMuted: (muted: boolean) => void
	setMasterVolume: (volume: number) => void
	setSfxVolume: (volume: number) => void
	/** Reserved for future background music; no music Howls are registered yet. */
	setMusicVolume: (volume: number) => void
	/** Read-only snapshot; use setters to update. */
	preferences: Readonly<AudioPreferences>
}

export const AudioContext = createContext<AudioContextValue | null>(null)

export function useAudio(): AudioContextValue {
	const ctx = useContext(AudioContext)
	if (!ctx) {
		throw new Error("useAudio must be used within AudioProvider")
	}
	return ctx
}
