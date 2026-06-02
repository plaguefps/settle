import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/game-schemas"
import { Effect } from "effect"
import { InvalidActionError } from "@/errors/game"
import { handleBuildCity, handleBuildRoad, handleBuildSettlement } from "@/game/state/build-actions"
import {
	handleActivateKnight,
	handleBuyDevCard,
	handlePlayMonopoly,
	handlePlayYearOfPlenty,
} from "@/game/state/dev-card-actions"
import {
	handleAddBot,
	handleKick,
	handleRemoveBot,
	handleSetVisibility,
	handleStartGame,
	handleToggleReady,
	handleUpdateSettings,
} from "@/game/state/lobby-actions"
import { handlePlaceRoadBuilding, handlePlayRoadBuilding } from "@/game/state/road-building-actions"
import { handleDiscard, handleMoveRobber } from "@/game/state/robber-actions"
import { handleSetupBuildRoad, handleSetupBuildSettlement } from "@/game/state/setup-actions"
import {
	handleAcceptTrade,
	handleBankTrade,
	handleCancelTrade,
	handleConfirmTrade,
	handleCounterTrade,
	handleOfferTrade,
	handleRejectTrade,
} from "@/game/state/trade-actions"
import { handleEndTurn, handleRollDice } from "@/game/state/turn-actions"
import { tryAutoEndTurnForVictory } from "@/game/state/turn-flow"
import { applyTurnTimerAfterAction } from "@/game/turn-timer"

/** Applies an action to the game state, returning the updated state. */
export function applyAction(state: GameState, action: GameAction, playerId: string) {
	const stateBefore = state
	return Effect.gen(function* () {
		const result = yield* applyActionInner(state, action, playerId)
		if (result.phase !== "playing") return result
		const timerActions = new Set<GameAction["type"]>(["heartbeat", "reconnect"])
		if (timerActions.has(action.type)) return result
		const withTimer = applyTurnTimerAfterAction(result, action, stateBefore)
		return tryAutoEndTurnForVictory(withTimer)
	})
}

function applyActionInner(state: GameState, action: GameAction, playerId: string) {
	return Effect.gen(function* () {
		switch (action.type) {
			case "toggle_ready":
				return yield* handleToggleReady(state, playerId)
			case "set_visibility":
				return yield* handleSetVisibility(state, playerId, action.public)
			case "update_settings":
				return yield* handleUpdateSettings(state, playerId, action.settings)
			case "kick_player":
				return yield* handleKick(state, playerId, action.playerId)
			case "add_bot":
				return yield* handleAddBot(state, playerId)
			case "remove_bot":
				return yield* handleRemoveBot(state, playerId, action.playerId)
			case "start_game":
				return yield* handleStartGame(state, playerId)
			case "setup_build_settlement":
				return yield* handleSetupBuildSettlement(state, playerId, action.intersectionId)
			case "setup_build_road":
				return yield* handleSetupBuildRoad(state, playerId, action.edgeId)
			case "roll_dice":
				return yield* handleRollDice(state, playerId)
			case "end_turn":
				return yield* handleEndTurn(state, playerId)
			case "build_road":
				return yield* handleBuildRoad(state, playerId, action.edgeId)
			case "build_settlement":
				return yield* handleBuildSettlement(state, playerId, action.intersectionId)
			case "build_city":
				return yield* handleBuildCity(state, playerId, action.intersectionId)
			case "buy_dev_card":
				return yield* handleBuyDevCard(state, playerId)
			case "activate_knight":
				return yield* handleActivateKnight(state, playerId, action.cardId)
			case "play_road_building":
				return yield* handlePlayRoadBuilding(state, playerId, action.cardId, action.edgeId)
			case "place_road_building":
				return yield* handlePlaceRoadBuilding(state, playerId, action.edgeId)
			case "play_year_of_plenty":
				return yield* handlePlayYearOfPlenty(state, playerId, action.cardId, [...action.resources])
			case "play_monopoly":
				return yield* handlePlayMonopoly(state, playerId, action.cardId, action.resource)
			case "move_robber":
				return yield* handleMoveRobber(state, playerId, action.hexId, action.stealFrom)
			case "discard":
				return yield* handleDiscard(state, playerId, { ...action.cards })
			case "bank_trade":
				return yield* handleBankTrade(state, playerId, action.give, action.receive)
			case "offer_trade":
				return yield* handleOfferTrade(
					state,
					playerId,
					action.offer,
					action.request,
					action.offerAny,
					action.requestAny,
					action.targetId,
				)
			case "counter_trade":
				return yield* handleCounterTrade(
					state,
					playerId,
					action.parentOfferId,
					action.offer,
					action.request,
					action.offerAny,
					action.requestAny,
				)
			case "accept_trade":
				return yield* handleAcceptTrade(state, playerId, action.offerId, action.give)
			case "confirm_trade":
				return yield* handleConfirmTrade(
					state,
					playerId,
					action.offerId,
					action.withPlayerId,
					action.take,
				)
			case "reject_trade":
				return yield* handleRejectTrade(state, playerId, action.offerId)
			case "cancel_trade":
				return yield* handleCancelTrade(state, playerId, action.offerId)
			case "heartbeat":
			case "reconnect":
				return state
			default:
				return yield* new InvalidActionError({
					action: (action as { type: string }).type,
					reason: "Unknown action",
					phase: state.phase,
				})
		}
	})
}
