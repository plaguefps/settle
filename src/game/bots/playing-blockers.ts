import type { GameState } from "@/game/state/game-schemas"
import { listBuildableRoadEdges } from "@/game/rules/validators"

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
