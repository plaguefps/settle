import type { GameState } from "@/shared/game/protocol/state/game"
import { initialBankStock } from "@/shared/game/trading/trade"

/** Match fields shared by new rooms and cleared match state after lobby/rematch transitions. */
export type ClearedMatchFields = Pick<
	GameState,
	| "winnerId"
	| "playerStates"
	| "board"
	| "roads"
	| "buildings"
	| "currentPlayerIndex"
	| "setupRound"
	| "setupStep"
	| "setupTurnOrder"
	| "setupPendingIntersection"
	| "lastDice"
	| "hasRolled"
	| "hasBuiltThisTurn"
	| "devCardPlayedThisTurn"
	| "longestRoadPlayerId"
	| "largestArmyPlayerId"
	| "pendingDiscard"
	| "pendingRobberMove"
	| "roadBuildingPending"
	| "activeTradeOffers"
	| "bankStock"
	| "devDeck"
	| "actionLog"
	| "turnRollDeadlineMs"
	| "turnActionDeadlineMs"
	| "turnDiscardDeadlineMs"
	| "turnActionFrozenRemainingMs"
>

/** Canonical empty-match snapshot used when creating or resetting a room's active match. */
export function clearedMatchFields(): ClearedMatchFields {
	return {
		winnerId: null,
		playerStates: [],
		board: null,
		roads: [],
		buildings: [],
		currentPlayerIndex: 0,
		setupRound: null,
		setupStep: 0,
		setupTurnOrder: [],
		setupPendingIntersection: null,
		lastDice: null,
		hasRolled: false,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
		longestRoadPlayerId: null,
		largestArmyPlayerId: null,
		pendingDiscard: [],
		pendingRobberMove: false,
		roadBuildingPending: null,
		activeTradeOffers: [],
		bankStock: initialBankStock(),
		devDeck: [],
		actionLog: [],
		turnRollDeadlineMs: null,
		turnActionDeadlineMs: null,
		turnDiscardDeadlineMs: null,
		turnActionFrozenRemainingMs: null,
	}
}

/** Clears in-match fields back to the lobby baseline while preserving room metadata. */
export function withClearedMatchState(state: GameState): GameState {
	return {
		...state,
		...clearedMatchFields(),
	}
}
