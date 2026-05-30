import type { AppError } from "@/errors"
import { Result } from "better-result"
import { insufficientResourcesError, invalidActionError } from "@/errors/game"
import { canBuildSettlement } from "../rules/validators"
import { BUILD_COSTS, creditBank, hasResources, subtractResources } from "../types"
import { appendLog } from "./game-log"
import {
	consumePiece,
	hasPiece,
	insufficientPiecesForPlayer,
	returnSettlementPiece,
} from "./piece-stock"
import { buildPlayingRoad } from "./place-road"
import { withPostRollPlayingTurn } from "./playing-turn"
import { updateBonuses } from "./turn-flow"
import { type GameState } from "./types"

/** Applies the `build road` action to game state. */
export function handleBuildRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<GameState, AppError> {
	return withPostRollPlayingTurn(state, playerId, "build_road", ({ state, ps }) => {
		const free = ps.freeRoads > 0
		if (!free && !hasResources(ps.hand, BUILD_COSTS.road)) {
			return Result.err(insufficientResourcesError(BUILD_COSTS.road, ps.hand))
		}

		const built = buildPlayingRoad(state, playerId, edgeId, "build_road")
		if (Result.isError(built)) return built

		let next: GameState = {
			...built.value,
			playerStates: built.value.playerStates.map(p => {
				if (p.userId !== playerId) return p
				return {
					...p,
					hand: free ? p.hand : subtractResources(p.hand, BUILD_COSTS.road),
					freeRoads: free ? p.freeRoads - 1 : p.freeRoads,
				}
			}),
			bankStock: free ? built.value.bankStock : creditBank(built.value.bankStock, BUILD_COSTS.road),
		}
		next = updateBonuses(next)
		return Result.ok(next)
	})
}

/** Applies the `build settlement` action to game state. */
export function handleBuildSettlement(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<GameState, AppError> {
	return withPostRollPlayingTurn(state, playerId, "build_settlement", ({ state, ps }) => {
		if (!hasResources(ps.hand, BUILD_COSTS.settlement)) {
			return Result.err(insufficientResourcesError(BUILD_COSTS.settlement, ps.hand))
		}
		if (!hasPiece(ps, "settlement")) {
			return Result.err(insufficientPiecesForPlayer("settlement", ps))
		}
		const check = canBuildSettlement(state, intersectionId, playerId, false)
		if (Result.isError(check)) {
			return Result.err(
				invalidActionError({
					action: "build_settlement",
					reason: check.error.reason,
					phase: state.phase,
				}),
			)
		}

		let next: GameState = {
			...state,
			buildings: [...state.buildings, { intersectionId, playerId, kind: "settlement" }],
			bankStock: creditBank(state.bankStock, BUILD_COSTS.settlement),
			playerStates: state.playerStates.map(p => {
				if (p.userId !== playerId) return p
				const withPiece = consumePiece(p, "settlement")
				return { ...withPiece, hand: subtractResources(withPiece.hand, BUILD_COSTS.settlement) }
			}),
		}
		next = appendLog(next, { kind: "built", userId: playerId, piece: "settlement" })
		next = updateBonuses(next)
		return Result.ok(next)
	})
}

/** Applies the `build city` action to game state. */
export function handleBuildCity(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<GameState, AppError> {
	return withPostRollPlayingTurn(state, playerId, "build_city", ({ state, ps }) => {
		const building = state.buildings.find(
			b => b.intersectionId === intersectionId && b.playerId === playerId,
		)
		if (!building || building.kind !== "settlement") {
			return Result.err(
				invalidActionError({
					action: "build_city",
					reason: "No settlement to upgrade",
					phase: state.phase,
				}),
			)
		}
		if (!hasResources(ps.hand, BUILD_COSTS.city)) {
			return Result.err(insufficientResourcesError(BUILD_COSTS.city, ps.hand))
		}
		if (!hasPiece(ps, "city")) {
			return Result.err(insufficientPiecesForPlayer("city", ps))
		}

		let next: GameState = {
			...state,
			buildings: state.buildings.map(b =>
				b.intersectionId === intersectionId && b.playerId === playerId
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
		return Result.ok(next)
	})
}
