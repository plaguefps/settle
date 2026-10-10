import type { GameLogEntry } from "@/shared/game/protocol/state/log"

export const ACTION_LOG_CATCH_UP_THRESHOLD = 6

export type ActionLogDelta = {
	newEntries: readonly GameLogEntry[]
	skipCatchUp: boolean
}

export type ActionLogDeltaResult = {
	delta: ActionLogDelta
	nextIndex: number
	logShrunk: boolean
}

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
