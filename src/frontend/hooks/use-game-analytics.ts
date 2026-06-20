import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { useMemo } from "react"
import {
	computeGameAnalytics,
	type GameAnalytics,
} from "@/shared/game/analytics/compute-game-analytics"
import { selectViewerActionLog } from "@/shared/game/core/game-log"

type UseGameAnalyticsInput = {
	publicState: GamePublicState | null
	privateState: PlayerPrivateState | null
	viewerUserId: UserId
	enabled?: boolean
}

/** Memoized analytics snapshot for the current viewer. */
export function useGameAnalytics({
	publicState,
	privateState,
	viewerUserId,
	enabled = true,
}: UseGameAnalyticsInput): GameAnalytics | null {
	return useMemo(() => {
		if (!enabled || !publicState) return null
		const actionLog = selectViewerActionLog(publicState.actionLog, privateState?.actionLog ?? null)
		return computeGameAnalytics({
			publicState,
			actionLog,
			viewerUserId,
			viewerTotalVictoryPoints: privateState?.totalVictoryPoints,
		})
	}, [enabled, publicState, privateState, viewerUserId])
}
