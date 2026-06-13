import { useLayoutEffect, useRef } from "react"
import { useAudio } from "@/frontend/audio/audio-context"
import { collectSoundIntentsFromLogEntries } from "@/frontend/audio/sound-log-dispatcher"
import {
	collectStateSoundIntents,
	emptyStateSoundSnapshot,
	rebaselineStateSoundOnLogShrink,
	stateSoundSnapshotFrom,
	type StateSoundSnapshot,
} from "@/frontend/audio/state-sound-dispatcher"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { computeActionLogDelta } from "@/frontend/lib/action-log-delta"
import { selectAnimationActionLog } from "@/shared/game/core/game-log"

/** Drives SFX from action log diffs and bonus/your-turn state transitions. */
export function useGameSounds(): void {
	const { publicState, privateState, viewerUserId } = useRoomViewerState()
	const { playSound, playNextDiceRoll } = useAudio()

	const lastLogIndexRef = useRef(0)
	const previousStateSoundRef = useRef<StateSoundSnapshot>(emptyStateSoundSnapshot())
	const stateInitializedRef = useRef(false)

	const actionLog = selectAnimationActionLog(publicState?.actionLog ?? [], privateState?.actionLog)

	useLayoutEffect(() => {
		const { delta, nextIndex, logShrunk } = computeActionLogDelta(
			actionLog,
			lastLogIndexRef.current,
		)
		lastLogIndexRef.current = nextIndex

		if (!logShrunk && !delta.skipCatchUp && delta.newEntries.length > 0) {
			for (const intent of collectSoundIntentsFromLogEntries(delta.newEntries)) {
				if (intent.kind === "dice_roll") {
					playNextDiceRoll()
				} else {
					playSound(intent.id)
				}
			}
		}

		if (!publicState) {
			if (logShrunk) {
				previousStateSoundRef.current = rebaselineStateSoundOnLogShrink(null)
				stateInitializedRef.current = true
			}
			return
		}

		const nextSnapshot = stateSoundSnapshotFrom(publicState)

		if (logShrunk) {
			previousStateSoundRef.current = rebaselineStateSoundOnLogShrink(publicState)
			stateInitializedRef.current = true
			return
		}

		if (!stateInitializedRef.current) {
			stateInitializedRef.current = true
			previousStateSoundRef.current = nextSnapshot
			return
		}

		for (const soundId of collectStateSoundIntents(
			previousStateSoundRef.current,
			nextSnapshot,
			viewerUserId,
		)) {
			playSound(soundId)
		}

		previousStateSoundRef.current = nextSnapshot
	}, [actionLog, publicState, playNextDiceRoll, playSound, viewerUserId])
}
