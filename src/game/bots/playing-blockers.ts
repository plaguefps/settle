import type { GameState } from "@/game/state/game-schemas"
import { hasOutgoingTradeOffer } from "@/game/rules/trade"
import { listBuildableRoadEdges } from "@/game/rules/validators"
import { canAutoEndTurn } from "@/game/turn-timer"

/** True when the bot may end turn (waits on open offers they created). */
export function canBotAutoEndTurn(state: GameState, botId: string): boolean {
	return canAutoEndTurn(state) && !hasOutgoingTradeOffer(state, botId)
}

/** Clears road-building when no legal placements remain (avoids a permanent bot stall). */
export function clearStuckRoadBuilding(state: GameState): GameState {
	const pending = state.roadBuildingPending
	if (!pending) return state
	if (listBuildableRoadEdges(state, pending.userId).length > 0) return state
	return { ...state, roadBuildingPending: null }
}

/** Prepare state before bot action selection (mutates nothing on the caller's object). */
export function prepareBotActionState(state: GameState): GameState {
	return clearStuckRoadBuilding(state)
}
