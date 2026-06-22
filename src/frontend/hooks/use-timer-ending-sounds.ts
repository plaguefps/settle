import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useEffect, useRef } from "react"
import { useAudio } from "@/frontend/audio/audio-context"
import {
	collectDeadlineSnapshots,
	collectTimerWarningFiredKeys,
	isAnyDeadlineInTimerWarningZone,
	pruneInactiveDeadlineKeys,
} from "@/frontend/audio/timer-ending-sound-logic"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"

const POLL_MS = 250

/** Plays timer_ending once when any active deadline enters its last 5 seconds. */
export function useTimerEndingSounds(): void {
	const { publicState } = useRoomViewerState()
	const { playTimerEnding, stopTimerEnding } = useAudio()
	const publicStateRef = useRef<GamePublicState | null>(publicState)
	const firedRef = useRef(new Set<string>())
	const wasInWarningZoneRef = useRef(false)

	useEffect(() => {
		publicStateRef.current = publicState
	}, [publicState])

	useEffect(() => {
		const check = () => {
			const state = publicStateRef.current
			if (!state) return

			const now = Date.now()
			const deadlines = collectDeadlineSnapshots(state)
			const inWarningZone = isAnyDeadlineInTimerWarningZone(deadlines, now)

			if (!inWarningZone && wasInWarningZoneRef.current) {
				stopTimerEnding()
			}
			wasInWarningZoneRef.current = inWarningZone

			firedRef.current = pruneInactiveDeadlineKeys(deadlines, firedRef.current)

			if (!inWarningZone) return

			const newlyFired = collectTimerWarningFiredKeys(deadlines, now, firedRef.current)
			if (newlyFired.length === 0) return

			for (const key of newlyFired) {
				firedRef.current.add(key)
			}
			playTimerEnding()
		}

		check()
		const id = setInterval(check, POLL_MS)
		return () => {
			clearInterval(id)
			stopTimerEnding()
			wasInWarningZoneRef.current = false
			firedRef.current.clear()
		}
	}, [playTimerEnding, stopTimerEnding])
}
