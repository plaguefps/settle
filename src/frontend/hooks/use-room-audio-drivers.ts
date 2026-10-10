import { useGameSounds } from "@/frontend/hooks/use-game-sounds"
import { useTimerEndingSounds } from "@/frontend/hooks/use-timer-ending-sounds"

export function useRoomAudioDrivers(): void {
	useGameSounds()
	useTimerEndingSounds()
}
