import type { GameAction } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import { isAutomatedSeat, isBotPlayer } from "@/shared/game/bots/bot-player"
import { enumerateDiscardAction } from "@/shared/game/bots/enumerate-legal-actions"
import {
	planCurrentBotPlayingAction,
	planRoadBuildingPlacement,
} from "@/shared/game/bots/plan-playing-turn"
import { prepareBotActionState } from "@/shared/game/bots/playing-blockers"
import { canBotAutoEndTurn } from "@/shared/game/bots/playing-blockers"
import { chooseSetupAction } from "@/shared/game/bots/setup-strategy"
import { pickTradeConfirmation, pickTradeResponse } from "@/shared/game/bots/trade-strategy"
import { getCurrentSetupPlayerUserId } from "@/shared/game/building/setup-actions"
import { hasPendingDiscards } from "@/shared/game/core/playing-turn"
import { getCurrentPlayer } from "@/shared/game/core/state-types"
import { isEligibleTradeResponder } from "@/shared/game/trading/trade"

/** Bot decision. */
export type BotDecision = {
	action: GameAction
	playerId: UserId
}

/** End turn for the current bot when legally allowed; used by the picker and GameRoomDO. */
export function botEndTurnDecision(state: GameState): BotDecision | null {
	const current = getCurrentPlayer(state)
	if (
		!current ||
		!isAutomatedSeat(state, current.userId) ||
		!canBotAutoEndTurn(state, current.userId)
	) {
		return null
	}
	return { action: { type: "end_turn" }, playerId: current.userId }
}

function pickPendingDiscard(state: GameState): BotDecision | null {
	for (const botId of state.pendingDiscard) {
		if (!isAutomatedSeat(state, botId)) continue
		const discard = enumerateDiscardAction(state, botId)
		if (discard) return { action: discard, playerId: botId }
	}
	return null
}

function pickPendingRoadBuilding(state: GameState) {
	return Effect.gen(function* () {
		for (const ps of state.playerStates) {
			if (!isAutomatedSeat(state, ps.userId)) continue
			const action = yield* planRoadBuildingPlacement(state, ps.userId)
			if (action) return { action, playerId: ps.userId } as BotDecision
		}
		return null
	})
}

function pickTradeConfirmations(state: GameState): Effect.Effect<BotDecision | null> {
	return Effect.gen(function* () {
		for (const ps of state.playerStates) {
			if (!isAutomatedSeat(state, ps.userId)) continue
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
				if (!isAutomatedSeat(state, ps.userId)) continue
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
	if (!currentId || !isAutomatedSeat(state, currentId)) return null
	const action = chooseSetupAction(state, currentId)
	if (!action) return null
	return { action, playerId: currentId }
}

function pickPlayingTurn(state: GameState) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") return null
		const current = getCurrentPlayer(state)
		if (!current || !isAutomatedSeat(state, current.userId)) return null
		if (hasPendingDiscards(state)) return null

		const action = yield* planCurrentBotPlayingAction(state, current.userId)
		if (action) return { action, playerId: current.userId } as BotDecision
		return botEndTurnDecision(state)
	})
}

/** Selects next bot action. */
export function pickNextBotAction(state: GameState) {
	return Effect.gen(function* () {
		if (state.phase === "finished" || state.phase === "lobby") return null

		const prepared = prepareBotActionState(state)
		const current = getCurrentPlayer(prepared)
		const currentBotTurn =
			prepared.phase === "playing" && current != null && isAutomatedSeat(prepared, current.userId)

		return (
			pickPendingDiscard(prepared) ??
			(yield* pickPendingRoadBuilding(prepared)) ??
			(yield* pickTradeConfirmations(prepared)) ??
			(currentBotTurn ? yield* pickPlayingTurn(prepared) : null) ??
			(yield* pickTradeResponses(prepared)) ??
			pickSetupTurn(prepared)
		)
	})
}

/** Lobby / roster checks that have an `isBot` flag on the player record. */
export { isBotPlayer }
