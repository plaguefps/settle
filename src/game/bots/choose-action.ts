import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { scoreActionBonus, wouldBenefitFromDevCard } from "@/game/bots/action-scoring"
import { isBotUserId } from "@/game/bots/bot-player"
import { buildBotView } from "@/game/bots/bot-view"
import { shouldPlayKnightBeforeRoll } from "@/game/bots/dev-card-strategy"
import {
	enumerateDiscardAction,
	enumeratePlayingTurnActions,
} from "@/game/bots/enumerate-legal-actions"
import { evaluatePosition, scoreAfterSimulatedAction } from "@/game/bots/evaluate-position"
import { chooseSetupAction } from "@/game/bots/setup-strategy"
import { pickTradeResponse } from "@/game/bots/trade-strategy"
import { isEligibleTradeResponder } from "@/game/rules/trade"
import { listBuildableRoadEdges } from "@/game/rules/validators"
import { getCurrentSetupPlayerUserId } from "@/game/state/apply-action"
import { applyAction } from "@/game/state/apply-action"
import { getCurrentPlayer, getPlayerState } from "@/game/state/types"
import { canAutoEndTurn, pickAutoRoadBuildingAction } from "@/game/turn-timer"

/** Minimum evaluatePosition gain required before the bot takes another build/trade/etc. */
const MIN_ACTION_SCORE_GAIN = 3

export const BOT_DIFFICULTY = "hard" as const

export type BotDecision = {
	action: GameAction
	playerId: string
}

function chooseBestAction(
	state: GameState,
	botId: string,
	candidates: GameAction[],
): GameAction | null {
	const view = buildBotView(state, botId)
	if (!view || candidates.length === 0) return null

	const baseScore = evaluatePosition(view, state)
	let best: GameAction | null = null
	let bestScore = baseScore - 1

	for (const action of candidates) {
		if (action.type === "end_turn") {
			if (best == null) best = action
			continue
		}
		const sim = applyAction(structuredClone(state), action, botId)
		if (Result.isError(sim)) continue
		const score =
			scoreAfterSimulatedAction(view, sim.value, botId) +
			scoreActionBonus(state, botId, action, view)
		if (score > bestScore) {
			bestScore = score
			best = action
		}
	}

	if (best?.type === "end_turn" && bestScore <= baseScore) {
		return best
	}
	return best
}

function choosePlayingTurnAction(state: GameState, botId: string): GameAction | null {
	const ps = getPlayerState(state, botId)
	if (!ps) return null

	if (!state.hasRolled) {
		const knights = ps.devCards.filter(c => c.type === "knight" && c.playable && !c.playedThisTurn)
		if (knights.length > 0 && shouldPlayKnightBeforeRoll(state, botId)) {
			return { type: "activate_knight", cardId: knights[0]!.id }
		}
		return { type: "roll_dice" }
	}

	const viewForDev = buildBotView(state, botId)
	if (viewForDev && wouldBenefitFromDevCard(viewForDev, state)) {
		const buy: GameAction = { type: "buy_dev_card" }
		if (Result.isOk(applyAction(structuredClone(state), buy, botId))) {
			return buy
		}
	}

	const candidates = enumeratePlayingTurnActions(state, botId)
	const expansion = candidates.filter(a => a.type === "build_road" || a.type === "build_settlement")
	if (expansion.length > 0) {
		const best = chooseBestAction(state, botId, expansion)
		if (best) return best
	}

	const nonEnd = candidates.filter(a => a.type !== "end_turn")
	if (nonEnd.length > 0) {
		const best = chooseBestAction(state, botId, nonEnd)
		if (best) {
			if (canAutoEndTurn(state)) {
				const view = buildBotView(state, botId)
				if (view) {
					const baseScore = evaluatePosition(view, state)
					const sim = applyAction(structuredClone(state), best, botId)
					if (Result.isOk(sim)) {
						const gain = scoreAfterSimulatedAction(view, sim.value, botId) - baseScore
						if (gain < MIN_ACTION_SCORE_GAIN) {
							return { type: "end_turn" }
						}
					}
				}
			}
			return best
		}
	}
	if (canAutoEndTurn(state)) {
		return { type: "end_turn" }
	}
	return null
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
