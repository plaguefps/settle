import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { isBotUserId } from "@/game/bots/bot-player"
import { buildBotView } from "@/game/bots/bot-view"
import {
	enumerateDiscardAction,
	enumeratePlayingTurnActions,
} from "@/game/bots/enumerate-legal-actions"
import { chooseSetupAction } from "@/game/bots/setup-strategy"
import { chooseHighestScoredAction } from "@/game/bots/simulate-action"
import { pickTradeResponse } from "@/game/bots/trade-strategy"
import { isEligibleTradeResponder } from "@/game/rules/trade"
import { listBuildableRoadEdges } from "@/game/rules/validators"
import { getCurrentSetupPlayerUserId } from "@/game/state/apply-action"
import { getCurrentPlayer } from "@/game/state/types"
import { canAutoEndTurn, pickAutoRoadBuildingAction } from "@/game/turn-timer"

/** Minimum evaluatePosition gain required before the bot takes another build/trade/etc. */
const MIN_ACTION_SCORE_GAIN = 3

export const BOT_DIFFICULTY = "hard" as const

export type BotDecision = {
	action: GameAction
	playerId: string
}

function choosePlayingTurnAction(state: GameState, botId: string): GameAction | null {
	const candidates = enumeratePlayingTurnActions(state, botId)
	if (candidates.length === 0) return null

	const view = buildBotView(state, botId)
	if (!view) return null

	const minGain = canAutoEndTurn(state) ? MIN_ACTION_SCORE_GAIN : 0
	return chooseHighestScoredAction(state, view, botId, candidates, { minGainToAct: minGain })
}

function chooseRoadBuildingPending(state: GameState, botId: string): GameAction | null {
	const pending = state.roadBuildingPending
	if (!pending || pending.userId !== botId) return null
	const auto = pickAutoRoadBuildingAction(state)
	if (auto?.type === "place_road_building") {
		return { type: "place_road_building", edgeId: auto.edgeId }
	}
	const edges = listBuildableRoadEdges(state, botId)
	if (edges.length === 0) return null
	return { type: "place_road_building", edgeId: edges[0]! }
}

export function pickNextBotAction(state: GameState): BotDecision | null {
	if (state.phase === "finished" || state.phase === "lobby") return null

	for (const botId of state.pendingDiscard) {
		if (!isBotUserId(botId)) continue
		const discard = enumerateDiscardAction(state, botId)
		if (discard) return { action: discard, playerId: botId }
	}

	for (const ps of state.playerStates) {
		if (!isBotUserId(ps.userId)) continue
		const road = chooseRoadBuildingPending(state, ps.userId)
		if (road) return { action: road, playerId: ps.userId }
	}

	for (const offer of state.activeTradeOffers) {
		for (const ps of state.playerStates) {
			if (!isBotUserId(ps.userId)) continue
			if (!isEligibleTradeResponder(state, offer, ps.userId)) continue
			const response = pickTradeResponse(state, ps.userId, offer)
			if (response) return { action: response, playerId: ps.userId }
		}
	}

	if (state.phase === "setup") {
		const currentId = getCurrentSetupPlayerUserId(state)
		if (currentId && isBotUserId(currentId)) {
			const action = chooseSetupAction(state, currentId)
			if (action) return { action, playerId: currentId }
		}
	}

	if (state.phase === "playing") {
		const current = getCurrentPlayer(state)
		if (current && isBotUserId(current.userId)) {
			const action = choosePlayingTurnAction(state, current.userId)
			if (action) return { action, playerId: current.userId }
			if (canAutoEndTurn(state)) {
				return { action: { type: "end_turn" }, playerId: current.userId }
			}
		}
	}

	return null
}
