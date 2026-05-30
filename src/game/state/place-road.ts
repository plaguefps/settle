import type { AppError } from "@/errors"
import { Result } from "better-result"
import { invalidActionError, notYourTurnError } from "@/errors/game"
import { canBuildRoad } from "../rules/validators"
import { appendLog } from "./game-log"
import { consumePiece, hasPiece, insufficientPiecesForPlayer } from "./piece-stock"
import { getPlayerState, type GameState } from "./types"

/** Throws if road building placement is not satisfied. */
export function assertRoadBuildingPlacement(
	state: GameState,
	playerId: string,
	action: "place_road_building",
): Result<{ pending: { userId: string; buildsRemaining: number } }, AppError> {
	const pending = state.roadBuildingPending
	if (!pending || pending.userId !== playerId) {
		return Result.err(
			invalidActionError({
				action,
				reason: "No road building in progress",
				phase: state.phase,
			}),
		)
	}
	return Result.ok({ pending })
}

/** Build playing road. */
export function buildPlayingRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
	errorAction: "build_road" | "play_road_building" | "place_road_building",
): Result<GameState, AppError> {
	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!hasPiece(ps, "road")) {
		return Result.err(insufficientPiecesForPlayer("road", ps))
	}

	const check = canBuildRoad(state, edgeId, playerId, false)
	if (Result.isError(check)) {
		return Result.err(
			invalidActionError({
				action: errorAction,
				reason: check.error.reason,
				phase: state.phase,
			}),
		)
	}

	let next: GameState = {
		...state,
		roads: [...state.roads, { edgeId, playerId }],
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? consumePiece(p, "road") : p,
		),
	}
	next = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
	return Result.ok(next)
}
