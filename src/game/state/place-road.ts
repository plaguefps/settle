import type { GameState } from "@/game/state/game-schemas"
import { Effect } from "effect"
import { InvalidActionError, InsufficientPiecesError, NotYourTurnError } from "@/errors/game"
import { canBuildRoad } from "@/game/rules/validators"
import { appendLog } from "@/game/state/game-log"
import { consumePiece, hasPiece } from "@/game/state/piece-stock"
import { getPlayerState } from "@/game/state/types"

/** Throws if road building placement is not satisfied. */
export function assertRoadBuildingPlacement(
	state: GameState,
	playerId: string,
	action: "place_road_building",
) {
	return Effect.gen(function* () {
		const pending = state.roadBuildingPending
		if (!pending || pending.userId !== playerId) {
			return yield* new InvalidActionError({
				action,
				reason: "No road building in progress",
				phase: state.phase,
			})
		}
		return { pending }
	})
}

/** Build playing road. */
export function buildPlayingRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
	errorAction: "build_road" | "play_road_building" | "place_road_building",
) {
	return Effect.gen(function* () {
		const ps = getPlayerState(state, playerId)
		if (!ps) {
			return yield* new NotYourTurnError({ playerId })
		}
		if (!hasPiece(ps, "road")) {
			return yield* new InsufficientPiecesError({ piece: "road" })
		}

		if (!canBuildRoad(state, edgeId, playerId, false)) {
			return yield* new InvalidActionError({
				action: errorAction,
				reason: "Cannot place road here",
				phase: state.phase,
			})
		}

		let next: GameState = {
			...state,
			roads: [...state.roads, { edgeId, playerId }],
			playerStates: state.playerStates.map(p =>
				p.userId === playerId ? consumePiece(p, "road") : p,
			),
		}
		next = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
		return next
	})
}
