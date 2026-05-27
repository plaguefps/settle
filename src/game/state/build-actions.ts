import type { AppError } from "@/errors"
import { Result } from "better-result"
import {
	insufficientResourcesError,
	invalidActionError,
	type InsufficientResourcesError,
	type InvalidActionError,
	type NotYourTurnError,
	notYourTurnError,
	type WrongPhaseError,
	wrongPhaseError,
} from "@/errors/game"
import { canBuildRoad, canBuildSettlement } from "../rules/validators"
import { BUILD_COSTS, creditBank, hasResources, subtractResources } from "../types"
import { appendLog } from "./game-log"
import {
	consumePiece,
	hasPiece,
	insufficientPiecesForPlayer,
	returnSettlementPiece,
} from "./piece-stock"
import { robberBlocksTurnActions, withPlayingTurn } from "./playing-turn"
import { updateBonuses } from "./turn-flow"
import { getCurrentPlayer, getPlayerState, type GameState } from "./types"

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

export function handleBuildRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "build_road", ({ state, ps }) => {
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

export function handleBuildSettlement(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "build_settlement", ({ state, ps }) => {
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

export function handleBuildCity(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "build_city", ({ state, ps }) => {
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

export function handleBuyDevCard(
	state: GameState,
	playerId: string,
): Result<
	GameState,
	WrongPhaseError | NotYourTurnError | InsufficientResourcesError | InvalidActionError
> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const ps = getPlayerState(state, playerId)
	if (!ps || getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	const blockedDev = robberBlocksTurnActions(state)
	if (blockedDev) {
		return Result.err(
			invalidActionError({ action: "buy_dev_card", reason: blockedDev, phase: state.phase }),
		)
	}
	if (!state.hasRolled) {
		return Result.err(
			invalidActionError({
				action: "buy_dev_card",
				reason: "Must roll first",
				phase: state.phase,
			}),
		)
	}
	if (!hasResources(ps.hand, BUILD_COSTS.devCard)) {
		return Result.err(insufficientResourcesError(BUILD_COSTS.devCard, ps.hand))
	}
	if (state.devDeck.length === 0) {
		return Result.err(
			invalidActionError({ action: "buy_dev_card", reason: "Deck empty", phase: state.phase }),
		)
	}

	const [card, ...rest] = state.devDeck
	const newCard = {
		id: crypto.randomUUID(),
		type: card!,
		playable: false,
	}

	const playerStates = state.playerStates.map(p => {
		if (p.userId !== playerId) return p
		const updated = {
			...p,
			hand: subtractResources(p.hand, BUILD_COSTS.devCard),
			devCards: [...p.devCards, newCard],
		}
		if (card === "victory_point") updated.victoryPointCards += 1
		return updated
	})

	let next: GameState = {
		...state,
		devDeck: rest,
		playerStates,
		bankStock: creditBank(state.bankStock, BUILD_COSTS.devCard),
	}
	next = appendLog(next, { kind: "bought_dev_card", userId: playerId })
	return Result.ok(next)
}
