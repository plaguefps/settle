import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import {
	InsufficientPiecesError,
	InsufficientResourcesError,
	InvalidActionError,
} from "@/shared/errors/game"
import { buildPlayingRoad } from "@/shared/game/building/place-road"
import { canBuildSettlement } from "@/shared/game/building/validators"
import { appendLog } from "@/shared/game/core/game-log"
import { consumePiece, hasPiece, returnSettlementPiece } from "@/shared/game/core/piece-stock"
import { withPostRollPlayingTurn } from "@/shared/game/core/playing-turn"
import { updateBonuses } from "@/shared/game/core/turn-flow"
import { BUILD_COSTS, creditBank, hasResources, subtractResources } from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

/** Applies the `build road` action to game state. */
export function handleBuildRoad(state: GameState, playerId: UserId, edgeId: number) {
	return withPostRollPlayingTurn(state, playerId, "build_road", ({ state, ps }) =>
		Effect.gen(function* () {
			const free = ps.freeRoads > 0
			if (!free && !hasResources(ps.hand, BUILD_COSTS.road)) {
				return yield* new InsufficientResourcesError({
					needed: BUILD_COSTS.road,
					have: ps.hand,
				})
			}

			const next = yield* buildPlayingRoad(state, playerId, edgeId, "build_road").pipe(
				Effect.map(state => ({
					...state,
					playerStates: state.playerStates.map(p => {
						if (p.userId !== playerId) return p
						return {
							...p,
							hand: free ? p.hand : subtractResources(p.hand, BUILD_COSTS.road),
							freeRoads: free ? p.freeRoads - 1 : p.freeRoads,
						}
					}),
					bankStock: free ? state.bankStock : creditBank(state.bankStock, BUILD_COSTS.road),
				})),
				Effect.map(state => updateBonuses(state)),
			)

			return next
		}),
	)
}

/** Applies the `build settlement` action to game state. */
export function handleBuildSettlement(state: GameState, playerId: UserId, intersectionId: number) {
	return withPostRollPlayingTurn(state, playerId, "build_settlement", ({ state, ps }) =>
		Effect.gen(function* () {
			if (!hasResources(ps.hand, BUILD_COSTS.settlement)) {
				return yield* new InsufficientResourcesError({
					needed: BUILD_COSTS.settlement,
					have: ps.hand,
				})
			}
			if (!hasPiece(ps, "settlement")) {
				return yield* new InsufficientPiecesError({ piece: "settlement" })
			}
			if (!canBuildSettlement(state, intersectionId, playerId, false)) {
				return yield* new InvalidActionError({
					action: "build_settlement",
					reason: "Cannot place settlement here",
					phase: state.phase,
				})
			}

			let next: GameState = {
				...state,
				buildings: [
					...state.buildings,
					{ intersectionId, playerId: userIdToPlayerId(playerId), kind: "settlement" },
				],
				bankStock: creditBank(state.bankStock, BUILD_COSTS.settlement),
				playerStates: state.playerStates.map(p => {
					if (p.userId !== playerId) return p
					const withPiece = consumePiece(p, "settlement")
					return { ...withPiece, hand: subtractResources(withPiece.hand, BUILD_COSTS.settlement) }
				}),
			}
			next = appendLog(next, { kind: "built", userId: playerId, piece: "settlement" })
			next = updateBonuses(next)
			return next
		}),
	)
}

/** Applies the `build city` action to game state. */
export function handleBuildCity(state: GameState, playerId: UserId, intersectionId: number) {
	return withPostRollPlayingTurn(state, playerId, "build_city", ({ state, ps }) =>
		Effect.gen(function* () {
			const boardPlayerId = userIdToPlayerId(playerId)
			const building = state.buildings.find(
				b => b.intersectionId === intersectionId && b.playerId === boardPlayerId,
			)
			if (!building || building.kind !== "settlement") {
				return yield* new InvalidActionError({
					action: "build_city",
					reason: "No settlement to upgrade",
					phase: state.phase,
				})
			}
			if (!hasResources(ps.hand, BUILD_COSTS.city)) {
				return yield* new InsufficientResourcesError({
					needed: BUILD_COSTS.city,
					have: ps.hand,
				})
			}
			if (!hasPiece(ps, "city")) {
				return yield* new InsufficientPiecesError({ piece: "city" })
			}

			let next: GameState = {
				...state,
				buildings: state.buildings.map(b =>
					b.intersectionId === intersectionId && b.playerId === boardPlayerId
						? { ...b, kind: "city" as const }
						: b,
				),
				bankStock: creditBank(state.bankStock, BUILD_COSTS.city),
				playerStates: state.playerStates.map(p => {
					if (p.userId !== playerId) return p
					const withCity = consumePiece(p, "city")
					const withReturnedSettlement = returnSettlementPiece(withCity)
					return {
						...withReturnedSettlement,
						hand: subtractResources(withReturnedSettlement.hand, BUILD_COSTS.city),
					}
				}),
			}
			next = appendLog(next, { kind: "built", userId: playerId, piece: "city" })
			return next
		}),
	)
}
