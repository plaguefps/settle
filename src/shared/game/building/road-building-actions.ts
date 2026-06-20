import type { GameState, PlayerState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import { InsufficientPiecesError, InvalidActionError } from "@/shared/errors/game"
import { assertRoadBuildingPlacement, buildPlayingRoad } from "@/shared/game/building/place-road"
import { withPlayedDevCard } from "@/shared/game/core/dev-card-actions"
import { appendActivatedDevCard } from "@/shared/game/core/game-log"
import { pieceStock } from "@/shared/game/core/piece-stock"
import { updateBonuses } from "@/shared/game/core/turn-flow"

/** Applies the `place road building` action to game state. */
export function handlePlaceRoadBuilding(state: GameState, playerId: UserId, edgeId: number) {
	return assertRoadBuildingPlacement(state, playerId, "place_road_building").pipe(
		Effect.flatMap(({ pending }) =>
			buildPlayingRoad(state, playerId, edgeId, "place_road_building").pipe(
				Effect.map(built => {
					const buildsRemaining = pending.buildsRemaining - 1
					return {
						...built,
						roadBuildingPending: buildsRemaining > 0 ? { userId: playerId, buildsRemaining } : null,
					}
				}),
				Effect.map(state => updateBonuses(state)),
			),
		),
	)
}

/** Applies the `play road building` action to game state. */
export function handlePlayRoadBuilding(
	state: GameState,
	playerId: UserId,
	cardId: string,
	edgeId: number,
) {
	return Effect.gen(function* () {
		if (state.roadBuildingPending) {
			return yield* new InvalidActionError({
				action: "play_road_building",
				reason:
					state.roadBuildingPending.userId === playerId
						? "Use place_road_building for the second road"
						: "Another player is building roads",
				phase: state.phase,
			})
		}

		return yield* withPlayedDevCard(state, playerId, cardId, "road_building", ({ state: s, ps }) =>
			playFirstRoadBuildingRoad(s, playerId, ps, edgeId),
		).pipe(
			Effect.mapError(
				error =>
					new InvalidActionError({
						action: "play_road_building",
						reason: error.message,
						phase: state.phase,
					}),
			),
		)
	})
}

function playFirstRoadBuildingRoad(
	state: GameState,
	playerId: UserId,
	ps: PlayerState,
	edgeId: number,
) {
	return Effect.gen(function* () {
		if (pieceStock(ps, "road") < 2) {
			return yield* new InsufficientPiecesError({ piece: "road" })
		}

		const next = appendActivatedDevCard(state, playerId, "road_building")
		return yield* buildPlayingRoad(next, playerId, edgeId, "play_road_building").pipe(
			Effect.map(built => {
				let updated: GameState = {
					...built,
					devCardPlayedThisTurn: true,
					roadBuildingPending: { userId: playerId, buildsRemaining: 1 },
				}
				updated = updateBonuses(updated)
				return updated
			}),
		)
	})
}
