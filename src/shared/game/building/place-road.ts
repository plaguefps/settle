import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import { InvalidActionError, InsufficientPiecesError, NotYourTurnError } from "@/shared/errors/game"
import { canBuildRoad } from "@/shared/game/building/validators"
import { appendLog } from "@/shared/game/core/game-log"
import { consumePiece, hasPiece } from "@/shared/game/core/piece-stock"
import { getPlayerState } from "@/shared/game/core/state-types"
import { userIdToPlayerId } from "@/shared/types/ids"

/** Throws if road building placement is not satisfied. */
export function assertRoadBuildingPlacement(
	state: GameState,
	playerId: UserId,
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
	playerId: UserId,
	edgeId: number,
	errorAction: "build_road" | "play_road_building" | "place_road_building",
) {
	return Effect.gen(function* () {
		const ps = getPlayerState(state, playerId)
		if (!ps) {
			return yield* new NotYourTurnError({ playerId: userIdToPlayerId(playerId) })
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
			roads: [...state.roads, { edgeId, playerId: userIdToPlayerId(playerId) }],
			playerStates: state.playerStates.map(p =>
				p.userId === playerId ? consumePiece(p, "road") : p,
			),
		}
		next = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
		return next
	})
}
