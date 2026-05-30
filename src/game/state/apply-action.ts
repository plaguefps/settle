import type { GameAction } from "../protocol/messages"
import type { GameState } from "./types"
import type { AppError } from "@/errors"
import { Result } from "better-result"
import { invalidActionError } from "@/errors/game"
import { applyTurnTimerAfterAction } from "../turn-timer"
import { handleBuildCity, handleBuildRoad, handleBuildSettlement } from "./build-actions"
import {
	handleActivateKnight,
	handleBuyDevCard,
	handlePlayMonopoly,
	handlePlayYearOfPlenty,
} from "./dev-card-actions"
import {
	handleAddBot,
	handleKick,
	handleRemoveBot,
	handleSetVisibility,
	handleStartGame,
	handleToggleReady,
	handleUpdateSettings,
} from "./lobby-actions"
import { handlePlaceRoadBuilding, handlePlayRoadBuilding } from "./road-building-actions"
import { handleDiscard, handleMoveRobber } from "./robber-actions"
import { handleSetupBuildRoad, handleSetupBuildSettlement } from "./setup-actions"
import {
	handleAcceptTrade,
	handleBankTrade,
	handleCancelTrade,
	handleConfirmTrade,
	handleCounterTrade,
	handleOfferTrade,
	handleRejectTrade,
} from "./trade-actions"
import { handleEndTurn, handleRollDice } from "./turn-actions"
import { tryAutoEndTurnForVictory } from "./turn-flow"

/** Apply action. */
export function applyAction(
	state: GameState,
	action: GameAction,
	playerId: string,
): Result<GameState, AppError> {
	const stateBefore = state
	const result = applyActionInner(state, action, playerId)
	if (Result.isError(result)) return result
	if (result.value.phase !== "playing") return result
	const timerActions = new Set<GameAction["type"]>(["heartbeat", "reconnect"])
	if (timerActions.has(action.type)) return result
	const withTimer = applyTurnTimerAfterAction(result.value, action, stateBefore)
	return Result.ok(tryAutoEndTurnForVictory(withTimer))
}

function applyActionInner(
	state: GameState,
	action: GameAction,
	playerId: string,
): Result<GameState, AppError> {
	switch (action.type) {
		case "toggle_ready":
			return handleToggleReady(state, playerId)
		case "set_visibility":
			return handleSetVisibility(state, playerId, action.public)
		case "update_settings":
			return handleUpdateSettings(state, playerId, action.settings)
		case "kick_player":
			return handleKick(state, playerId, action.playerId)
		case "add_bot":
			return handleAddBot(state, playerId)
		case "remove_bot":
			return handleRemoveBot(state, playerId, action.playerId)
		case "start_game":
			return handleStartGame(state, playerId)
		case "setup_build_settlement":
			return handleSetupBuildSettlement(state, playerId, action.intersectionId)
		case "setup_build_road":
			return handleSetupBuildRoad(state, playerId, action.edgeId)
		case "roll_dice":
			return handleRollDice(state, playerId)
		case "end_turn":
			return handleEndTurn(state, playerId)
		case "build_road":
			return handleBuildRoad(state, playerId, action.edgeId)
		case "build_settlement":
			return handleBuildSettlement(state, playerId, action.intersectionId)
		case "build_city":
			return handleBuildCity(state, playerId, action.intersectionId)
		case "buy_dev_card":
			return handleBuyDevCard(state, playerId)
		case "activate_knight":
			return handleActivateKnight(state, playerId, action.cardId)
		case "play_road_building":
			return handlePlayRoadBuilding(state, playerId, action.cardId, action.edgeId)
		case "place_road_building":
			return handlePlaceRoadBuilding(state, playerId, action.edgeId)
		case "play_year_of_plenty":
			return handlePlayYearOfPlenty(state, playerId, action.cardId, action.resources)
		case "play_monopoly":
			return handlePlayMonopoly(state, playerId, action.cardId, action.resource)
		case "move_robber":
			return handleMoveRobber(state, playerId, action.hexId, action.stealFrom)
		case "discard":
			return handleDiscard(state, playerId, action.cards)
		case "bank_trade":
			return handleBankTrade(state, playerId, action.give, action.receive)
		case "offer_trade":
			return handleOfferTrade(
				state,
				playerId,
				action.offer,
				action.request,
				action.offerAny,
				action.requestAny,
				action.targetId,
			)
		case "counter_trade":
			return handleCounterTrade(
				state,
				playerId,
				action.parentOfferId,
				action.offer,
				action.request,
				action.offerAny,
				action.requestAny,
			)
		case "accept_trade":
			return handleAcceptTrade(state, playerId, action.offerId, action.give)
		case "confirm_trade":
			return handleConfirmTrade(state, playerId, action.offerId, action.withPlayerId, action.take)
		case "reject_trade":
			return handleRejectTrade(state, playerId, action.offerId)
		case "cancel_trade":
			return handleCancelTrade(state, playerId, action.offerId)
		case "heartbeat":
		case "reconnect":
			return Result.ok(state)
		default:
			return Result.err(
				invalidActionError({
					action: (action as { type: string }).type,
					reason: "Unknown action",
					phase: state.phase,
				}),
			)
	}
}
