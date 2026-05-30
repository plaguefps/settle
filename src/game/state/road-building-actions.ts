import type { GameState, PlayerState } from "./types"
import type { AppError } from "@/errors"
import { Result } from "better-result"
import { invalidActionError } from "@/errors/game"
import { withPlayedDevCard } from "./dev-card-actions"
import { appendActivatedDevCard } from "./game-log"
import { insufficientPiecesForPlayer, pieceStock } from "./piece-stock"
import { assertRoadBuildingPlacement, buildPlayingRoad } from "./place-road"
import { updateBonuses } from "./turn-flow"

/** Applies the `place road building` action to game state. */
export function handlePlaceRoadBuilding(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<GameState, AppError> {
	const placement = assertRoadBuildingPlacement(state, playerId, "place_road_building")
	if (Result.isError(placement)) return Result.err(placement.error)
	const { pending } = placement.value

	const built = buildPlayingRoad(state, playerId, edgeId, "place_road_building")
	if (Result.isError(built)) return built

	const buildsRemaining = pending.buildsRemaining - 1
	let next: GameState = {
		...built.value,
		roadBuildingPending: buildsRemaining > 0 ? { userId: playerId, buildsRemaining } : null,
	}
	next = updateBonuses(next)
	return Result.ok(next)
}

/** Applies the `play road building` action to game state. */
export function handlePlayRoadBuilding(
	state: GameState,
	playerId: string,
	cardId: string,
	edgeId: number,
): Result<GameState, AppError> {
	if (state.roadBuildingPending) {
		return Result.err(
			invalidActionError({
				action: "play_road_building",
				reason:
					state.roadBuildingPending.userId === playerId
						? "Use place_road_building for the second road"
						: "Another player is building roads",
				phase: state.phase,
			}),
		)
	}

	return withPlayedDevCard(state, playerId, cardId, "road_building", ({ state: s, ps }) =>
		playFirstRoadBuildingRoad(s, playerId, ps, edgeId),
	)
}

function playFirstRoadBuildingRoad(
	state: GameState,
	playerId: string,
	ps: PlayerState,
	edgeId: number,
): Result<GameState, AppError> {
	if (pieceStock(ps, "road") < 2) {
		return Result.err(insufficientPiecesForPlayer("road", ps))
	}

	let next = appendActivatedDevCard(state, playerId, "road_building")

	const built = buildPlayingRoad(next, playerId, edgeId, "play_road_building")
	if (Result.isError(built)) return built
	next = built.value

	next = {
		...next,
		devCardPlayedThisTurn: true,
		roadBuildingPending: { userId: playerId, buildsRemaining: 1 },
	}
	next = updateBonuses(next)
	return Result.ok(next)
}
