import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/game-schemas"
import { Effect } from "effect"
import { isBotPlayer, isBotUserId } from "@/game/bots/bot-player"
import { enumerateDiscardAction } from "@/game/bots/enumerate-legal-actions"
import {
	planCurrentBotPlayingAction,
	planRoadBuildingPlacement,
} from "@/game/bots/plan-playing-turn"
import { chooseSetupAction } from "@/game/bots/setup-strategy"
import { pickTradeConfirmation, pickTradeResponse } from "@/game/bots/trade-strategy"
import { isEligibleTradeResponder } from "@/game/rules/trade"
import { getCurrentSetupPlayerUserId } from "@/game/state/setup-actions"
import { getCurrentPlayer } from "@/game/state/types"

/** Bot decision. */
export type BotDecision = {
	action: GameAction
	playerId: string
}

function pickPendingDiscard(state: GameState): BotDecision | null {
	for (const botId of state.pendingDiscard) {
		if (!isBotUserId(botId)) continue
		const discard = enumerateDiscardAction(state, botId)
		if (discard) return { action: discard, playerId: botId }
	}
	return null
}

function pickPendingRoadBuilding(state: GameState) {
	return Effect.gen(function* () {
		for (const ps of state.playerStates) {
			if (!isBotUserId(ps.userId)) continue
			const action = yield* planRoadBuildingPlacement(state, ps.userId)
			if (action) return { action, playerId: ps.userId } as BotDecision
		}
		return null
	})
}

function pickTradeConfirmations(state: GameState): Effect.Effect<BotDecision | null> {
	return Effect.gen(function* () {
		for (const ps of state.playerStates) {
			if (!isBotUserId(ps.userId)) continue
			const action = yield* pickTradeConfirmation(state, ps.userId)
			if (action) return { action, playerId: ps.userId }
		}
		return null
	})
}

function pickTradeResponses(state: GameState): Effect.Effect<BotDecision | null> {
	return Effect.gen(function* () {
		for (const offer of state.activeTradeOffers) {
			for (const ps of state.playerStates) {
				if (!isBotUserId(ps.userId)) continue
				if (!isEligibleTradeResponder(state, offer, ps.userId)) continue
				const response = yield* pickTradeResponse(state, ps.userId, offer)
				if (response) return { action: response, playerId: ps.userId }
			}
		}
		return null
	})
}

function pickSetupTurn(state: GameState): BotDecision | null {
	if (state.phase !== "setup") return null
	const currentId = getCurrentSetupPlayerUserId(state)
	if (!currentId || !isBotUserId(currentId)) return null
	const action = chooseSetupAction(state, currentId)
	if (!action) return null
	return { action, playerId: currentId }
}

function pickPlayingTurn(state: GameState) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") return null
		const current = getCurrentPlayer(state)
		if (!current || !isBotUserId(current.userId)) return null
		const action = yield* planCurrentBotPlayingAction(state, current.userId)
		if (!action) return null
		return { action, playerId: current.userId } as BotDecision
	})
}

/** Selects next bot action. */
export function pickNextBotAction(state: GameState) {
	return Effect.gen(function* () {
		if (state.phase === "finished" || state.phase === "lobby") return null

		return (
			pickPendingDiscard(state) ??
			(yield* pickPendingRoadBuilding(state)) ??
			(yield* pickTradeConfirmations(state)) ??
			(yield* pickTradeResponses(state)) ??
			pickSetupTurn(state) ??
			(yield* pickPlayingTurn(state))
		)
	})
}

/** Lobby / roster checks that have an `isBot` flag on the player record. */
export { isBotPlayer }
