import type { BotView } from "@/game/bots/bot-view"
import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { scoreActionBonus } from "@/game/bots/action-scoring"
import { evaluatePosition, scoreAfterSimulatedAction } from "@/game/bots/evaluate-position"
import { applyAction } from "@/game/state/apply-action"

/** Clone game state. */
export function cloneGameState(state: GameState): GameState {
	return structuredClone(state)
}

/** True when legal bot action. */
export function isLegalBotAction(state: GameState, action: GameAction, botId: string): boolean {
	return Result.isOk(applyAction(cloneGameState(state), action, botId))
}

/** Simulate bot action. */
export function simulateBotAction(state: GameState, action: GameAction, botId: string) {
	return applyAction(cloneGameState(state), action, botId)
}

/** Total heuristic score for a candidate action (position delta + action bonuses). */
export function scoreBotCandidate(
	state: GameState,
	view: BotView,
	botId: string,
	action: GameAction,
	baseScore: number,
): number | null {
	if (action.type === "end_turn") {
		return baseScore
	}
	const sim = simulateBotAction(state, action, botId)
	if (Result.isError(sim)) return null
	return (
		scoreAfterSimulatedAction(view, sim.value, botId) + scoreActionBonus(state, botId, action, view)
	)
}

/** Selects highest scored action. */
export function chooseHighestScoredAction(
	state: GameState,
	view: BotView,
	botId: string,
	candidates: GameAction[],
	options?: { minGainToAct?: number },
): GameAction | null {
	if (candidates.length === 0) return null

	const baseScore = evaluatePosition(view, state)
	const minGain = options?.minGainToAct ?? 0

	let best: GameAction | null = null
	let bestScore = -Infinity
	let bestNonEnd: GameAction | null = null
	let bestNonEndScore = -Infinity

	for (const action of candidates) {
		const score = scoreBotCandidate(state, view, botId, action, baseScore)
		if (score == null) continue

		if (action.type !== "end_turn" && score > bestNonEndScore) {
			bestNonEndScore = score
			bestNonEnd = action
		}
		if (score > bestScore) {
			bestScore = score
			best = action
		}
	}

	if (minGain > 0 && bestNonEnd) {
		const gain = bestNonEndScore - baseScore
		if (gain < minGain) {
			const endTurn = candidates.find(a => a.type === "end_turn")
			if (endTurn) return endTurn
		}
	}

	return best
}
