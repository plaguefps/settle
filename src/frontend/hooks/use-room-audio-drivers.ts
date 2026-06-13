import { useGameSounds } from "@/frontend/hooks/use-game-sounds"
import { useTimerEndingSounds } from "@/frontend/hooks/use-timer-ending-sounds"

/** Runs in-room SFX drivers (log + state + timer). */
export function useRoomAudioDrivers(): void {
	useGameSounds()
	useTimerEndingSounds()
}
