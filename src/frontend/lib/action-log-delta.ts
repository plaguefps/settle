import type { GameLogEntry } from "@/shared/game/protocol/state/log"

/** Skip log-driven SFX/animations when catching up after reconnect (many entries at once). */
export const ACTION_LOG_CATCH_UP_THRESHOLD = 6

export type ActionLogDelta = {
	newEntries: readonly GameLogEntry[]
	skipCatchUp: boolean
}

export type ActionLogDeltaResult = {
	delta: ActionLogDelta
	nextIndex: number
	/** Log length dropped below the cursor (new game / reconnect); do not replay entries. */
	logShrunk: boolean
}

/** Slice new action-log entries since `lastIndex`, with reconnect catch-up and shrink handling. */
export function computeActionLogDelta(
	actionLog: readonly GameLogEntry[],
	lastIndex: number,
): ActionLogDeltaResult {
	if (actionLog.length < lastIndex) {
		return {
			delta: { newEntries: [], skipCatchUp: false },
			nextIndex: actionLog.length,
			logShrunk: true,
		}
	}

	const newEntries = actionLog.slice(lastIndex)
	return {
		delta: {
			newEntries,
			skipCatchUp: newEntries.length >= ACTION_LOG_CATCH_UP_THRESHOLD,
		},
		nextIndex: actionLog.length,
		logShrunk: false,
	}
}
