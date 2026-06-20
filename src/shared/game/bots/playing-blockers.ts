import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { listBuildableRoadEdges } from "@/shared/game/building/validators"
import { hasOutgoingTradeOffer } from "@/shared/game/trading/trade"
import { canAutoEndTurn } from "@/shared/game/turn-timer"

/** True when the bot may end turn (waits on open offers they created). */
export function canBotAutoEndTurn(state: GameState, botId: UserId): boolean {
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
