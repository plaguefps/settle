import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { buildBotView } from "@/game/bots/bot-view"
import {
	enumeratePlayingTurnActions,
	enumerateRoadBuildingPlacements,
} from "@/game/bots/enumerate-legal-actions"
import { chooseHighestScoredAction } from "@/game/bots/simulate-action"
import { canAutoEndTurn } from "@/game/turn-timer"

/** Minimum evaluatePosition gain required before the bot takes another build/trade/etc. */
export const MIN_PLAYING_ACTION_SCORE_GAIN = 3

/** Score enumerated candidates with a single simulate pass per survivor. */
export function planPlayingTurnAction(
	state: GameState,
	botId: string,
	options?: { minGainToAct?: number },
): GameAction | null {
	const candidates = enumeratePlayingTurnActions(state, botId)
	if (candidates.length === 0) return null

	const view = buildBotView(state, botId)
	if (!view) return null

	const minGain = options?.minGainToAct ?? 0
	return chooseHighestScoredAction(state, view, botId, candidates, { minGainToAct: minGain })
}

/** Plan road building placement. */
export function planRoadBuildingPlacement(state: GameState, botId: string): GameAction | null {
	const candidates = enumerateRoadBuildingPlacements(state, botId)
	if (candidates.length === 0) return null

	const view = buildBotView(state, botId)
	if (!view) return null

	return chooseHighestScoredAction(state, view, botId, candidates)
}

/** Plan current bot playing action. */
export function planCurrentBotPlayingAction(state: GameState, botId: string): GameAction | null {
	const minGain = canAutoEndTurn(state) ? MIN_PLAYING_ACTION_SCORE_GAIN : 0
	return planPlayingTurnAction(state, botId, { minGainToAct: minGain })
}
