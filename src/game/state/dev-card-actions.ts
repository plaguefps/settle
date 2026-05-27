import type { AppError } from "@/errors"
import { Result } from "better-result"
import { invalidActionError, notYourTurnError, wrongPhaseError } from "@/errors/game"
import { addResources, debitBank, type DevCardType, type Resource } from "../types"
import { buildPlayingRoad } from "./build-actions"
import { appendActivatedDevCard, appendLog, toResourceRecord } from "./game-log"
import { insufficientPiecesForPlayer, pieceStock } from "./piece-stock"
import { updateBonuses } from "./turn-flow"
import { getCurrentPlayer, getPlayerState, type GameState } from "./types"

function playDevCard(
	state: GameState,
	playerId: string,
	cardId: string,
	expectedType: DevCardType,
	play: (state: GameState) => Result<GameState, AppError>,
): Result<GameState, AppError> {
	const action =
		expectedType === "knight" ? ("activate_knight" as const) : (`play_${expectedType}` as const)
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	if (getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}
	if ((state.pendingRobberMove ?? false) && expectedType !== "knight") {
		return Result.err(
			invalidActionError({
				action,
				reason: "Must move robber",
				phase: state.phase,
			}),
		)
	}
	if (state.roadBuildingPending?.userId === playerId) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Must finish Road Building",
				phase: state.phase,
			}),
		)
	}
	if (state.devCardPlayedThisTurn) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Already played dev card",
				phase: state.phase,
			}),
		)
	}
	if (!state.hasRolled && expectedType !== "knight") {
		return Result.err(
			invalidActionError({
				action,
				reason: "Must roll first",
				phase: state.phase,
			}),
		)
	}
	const ps = getPlayerState(state, playerId)
	const cardIdx = ps?.devCards.findIndex(c => c.id === cardId && c.playable) ?? -1
	if (cardIdx < 0) {
		return Result.err(
			invalidActionError({
				action,
				reason: "No playable card",
				phase: state.phase,
			}),
		)
	}
	const card = ps!.devCards[cardIdx]!
	if (card.type !== expectedType) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Card type mismatch",
				phase: state.phase,
			}),
		)
	}

	const result = play(state)
	if (Result.isError(result)) return result

	return Result.ok({
		...result.value,
		playerStates: result.value.playerStates.map(p => {
			if (p.userId !== playerId) return p
			const devCards = [...p.devCards]
			devCards.splice(cardIdx, 1)
			return { ...p, devCards }
		}),
	})
}

export function handleActivateKnight(
	state: GameState,
	playerId: string,
	cardId: string,
): Result<GameState, AppError> {
	return playDevCard(state, playerId, cardId, "knight", s => {
		if (!s.board)
			return Result.err(
				invalidActionError({ action: "activate_knight", reason: "No board", phase: s.phase }),
			)
		let next = appendActivatedDevCard(s, playerId, "knight")
		next = {
			...next,
			pendingRobberMove: true,
			devCardPlayedThisTurn: true,
			playerStates: next.playerStates.map(p =>
				p.userId === playerId ? { ...p, knightsPlayed: p.knightsPlayed + 1 } : p,
			),
		}
		next = updateBonuses(next)
		return Result.ok(next)
	})
}

export function handlePlaceRoadBuilding(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<GameState, AppError> {
	const pending = state.roadBuildingPending
	if (!pending || pending.userId !== playerId) {
		return Result.err(
			invalidActionError({
				action: "place_road_building",
				reason: "No road building in progress",
				phase: state.phase,
			}),
		)
	}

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

	return playDevCard(state, playerId, cardId, "road_building", s => {
		const ps = getPlayerState(s, playerId)
		if (!ps) {
			return Result.err(notYourTurnError(playerId))
		}
		if (pieceStock(ps, "road") < 2) {
			return Result.err(insufficientPiecesForPlayer("road", ps))
		}

		let next = appendActivatedDevCard(s, playerId, "road_building")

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
	})
}

export function handlePlayYearOfPlenty(
	state: GameState,
	playerId: string,
	cardId: string,
	resources: [Resource, Resource],
): Result<GameState, AppError> {
	return playDevCard(state, playerId, cardId, "year_of_plenty", s => {
		for (const r of resources) {
			if ((s.bankStock[r] ?? 0) < 1) {
				return Result.err(
					invalidActionError({
						action: "play_year_of_plenty",
						reason: `Bank has no ${r}`,
						phase: s.phase,
					}),
				)
			}
		}
		let bankStock = s.bankStock
		for (const r of resources) {
			bankStock = debitBank(bankStock, { [r]: 1 })
		}
		const took = toResourceRecord(
			resources.reduce<Partial<Record<Resource, number>>>((acc, r) => {
				acc[r] = (acc[r] ?? 0) + 1
				return acc
			}, {}),
		)
		let next = appendActivatedDevCard(s, playerId, "year_of_plenty")
		next = appendLog(next, {
			kind: "got_resources",
			userId: playerId,
			resources: took,
			source: "year_of_plenty",
		})
		next = {
			...next,
			bankStock,
			devCardPlayedThisTurn: true,
			playerStates: next.playerStates.map(p => {
				if (p.userId !== playerId) return p
				let hand = p.hand
				for (const r of resources) hand = addResources(hand, { [r]: 1 })
				return { ...p, hand }
			}),
		}
		return Result.ok(next)
	})
}

export function handlePlayMonopoly(
	state: GameState,
	playerId: string,
	cardId: string,
	resource: Resource,
): Result<GameState, AppError> {
	return playDevCard(state, playerId, cardId, "monopoly", s => {
		let total = 0
		const playerStates = s.playerStates.map(p => {
			if (p.userId === playerId) return p
			total += p.hand[resource]
			return { ...p, hand: { ...p.hand, [resource]: 0 } }
		})
		let next = appendActivatedDevCard(s, playerId, "monopoly")
		if (total > 0) {
			next = appendLog(next, {
				kind: "stole",
				source: "monopoly",
				thiefId: playerId,
				resource,
				amount: total,
			})
		}
		next = {
			...next,
			devCardPlayedThisTurn: true,
			playerStates: playerStates.map(p =>
				p.userId === playerId ? { ...p, hand: addResources(p.hand, { [resource]: total }) } : p,
			),
		}
		return Result.ok(next)
	})
}
