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
	setMusicVolume: (volume: number) => void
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
