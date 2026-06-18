import type { BotView } from "@/shared/game/bots/bot-view"
import type { GameAction } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect, Exit } from "effect"
import { scoreActionBonus } from "@/shared/game/bots/action-scoring"
import { evaluatePosition, scoreAfterSimulatedAction } from "@/shared/game/bots/evaluate-position"
import { applyAction } from "@/shared/game/core/apply-action"

/** Clone game state. */
export function cloneGameState(state: GameState): GameState {
	return structuredClone(state)
}

/** Simulate bot action. */
export function simulateBotAction(state: GameState, action: GameAction, botId: UserId) {
	return applyAction(cloneGameState(state), action, botId).pipe(Effect.exit)
}

/** Total heuristic score for a candidate action (position delta + action bonuses). */
function scoreBotCandidate(
	state: GameState,
	view: BotView,
	botId: UserId,
	action: GameAction,
	baseScore: number,
) {
	return Effect.gen(function* () {
		if (action.type === "end_turn") {
			return baseScore
		}
		const exit = yield* simulateBotAction(state, action, botId)
		if (Exit.isFailure(exit)) {
			return null
		}
		return (
			scoreAfterSimulatedAction(view, exit.value, botId) +
			scoreActionBonus(state, botId, action, view)
		)
	})
}

/** Selects highest scored action. */
export function chooseHighestScoredAction(
	state: GameState,
	view: BotView,
	botId: UserId,
	candidates: GameAction[],
	options?: { minGainToAct?: number },
) {
	return Effect.gen(function* () {
		if (candidates.length === 0) return null

		const baseScore = evaluatePosition(view, state)
		const minGain = options?.minGainToAct ?? 0

		let best: GameAction | null = null
		let bestScore = -Infinity
		let bestNonEnd: GameAction | null = null
		let bestNonEndScore = -Infinity

		for (const action of candidates) {
			const score = yield* scoreBotCandidate(state, view, botId, action, baseScore)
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
	})
}
