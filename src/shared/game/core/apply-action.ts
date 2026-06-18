import type { GameAction } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import { InvalidActionError } from "@/shared/errors/game"
import {
	handleBuildCity,
	handleBuildRoad,
	handleBuildSettlement,
} from "@/shared/game/building/build-actions"
import {
	handlePlaceRoadBuilding,
	handlePlayRoadBuilding,
} from "@/shared/game/building/road-building-actions"
import {
	handleSetupBuildRoad,
	handleSetupBuildSettlement,
} from "@/shared/game/building/setup-actions"
import {
	handleActivateKnight,
	handleBuyDevCard,
	handlePlayMonopoly,
	handlePlayYearOfPlenty,
} from "@/shared/game/core/dev-card-actions"
import {
	handleAddBot,
	handleKick,
	handleRemoveBot,
	handleSetVisibility,
	handleStartGame,
	handleToggleReady,
	handleUpdateSettings,
} from "@/shared/game/core/lobby-actions"
import { handleReturnToLobby } from "@/shared/game/core/match-lifecycle"
import { handleDiscard, handleMoveRobber } from "@/shared/game/core/robber-actions"
import { handleEndTurn, handleRollDice } from "@/shared/game/core/turn-actions"
import { tryAutoEndTurnForVictory } from "@/shared/game/core/turn-flow"
import {
	handleAcceptTrade,
	handleBankTrade,
	handleCancelTrade,
	handleConfirmTrade,
	handleCounterTrade,
	handleOfferTrade,
	handleRejectTrade,
} from "@/shared/game/trading/trade-actions"
import { applyTurnTimerAfterAction } from "@/shared/game/turn-timer"

/** Applies an action to the game state, returning the updated state. */
export function applyAction(state: GameState, action: GameAction, playerId: UserId) {
	const stateBefore = state
	return Effect.gen(function* () {
		const result = yield* applyActionInner(state, action, playerId)
		if (result.phase !== "playing") return result
		const withTimer = applyTurnTimerAfterAction(result, action, stateBefore)
		return tryAutoEndTurnForVictory(withTimer)
	})
}

function applyActionInner(state: GameState, action: GameAction, playerId: UserId) {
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
			case "return_to_lobby":
				return yield* handleReturnToLobby(state, playerId)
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
			default:
				return yield* new InvalidActionError({
					action: (action as { type: string }).type,
					reason: "Unknown action",
					phase: state.phase,
				})
		}
	})
}
