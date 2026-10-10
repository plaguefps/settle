import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import { buildBotView } from "@/shared/game/bots/bot-view"
import {
	enumeratePlayingTurnActions,
	enumerateRoadBuildingPlacements,
} from "@/shared/game/bots/enumerate-legal-actions"
import { chooseHighestScoredAction } from "@/shared/game/bots/simulate-action"
import { canAutoEndTurn } from "@/shared/game/turn-timer"

export const MIN_PLAYING_ACTION_SCORE_GAIN = 3

function planPlayingTurnAction(
	state: GameState,
	botId: UserId,
	options?: { minGainToAct?: number },
) {
	const candidates = enumeratePlayingTurnActions(state, botId)
	if (candidates.length === 0) return Effect.succeed(null)

	const view = buildBotView(state, botId)
	if (!view) return Effect.succeed(null)

	const minGain = options?.minGainToAct ?? 0
	return chooseHighestScoredAction(state, view, botId, candidates, { minGainToAct: minGain })
}

export function planRoadBuildingPlacement(state: GameState, botId: UserId) {
	const candidates = enumerateRoadBuildingPlacements(state, botId)
	if (candidates.length === 0) return Effect.succeed(null)

	const view = buildBotView(state, botId)
	if (!view) return Effect.succeed(null)

	return chooseHighestScoredAction(state, view, botId, candidates)
}

export function planCurrentBotPlayingAction(state: GameState, botId: UserId) {
	const minGain = canAutoEndTurn(state) ? MIN_PLAYING_ACTION_SCORE_GAIN : 0
	return planPlayingTurnAction(state, botId, { minGainToAct: minGain })
}
