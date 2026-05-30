import type { GameState, PlayerState } from "./types"
import type { AppError } from "@/errors"
import { Result } from "better-result"
import { insufficientResourcesError, invalidActionError } from "@/errors/game"
import {
	addResources,
	BUILD_COSTS,
	creditBank,
	debitBank,
	type DevCardType,
	hasResources,
	subtractResources,
	type Resource,
} from "../types"
import { appendActivatedDevCard, appendLog, toResourceRecord } from "./game-log"
import {
	assertPlayingTurnBase,
	assertPostRollPlayingTurn,
	withPostRollPlayingTurn,
} from "./playing-turn"
import { updateBonuses } from "./turn-flow"

/** Dev card play context. */
export type DevCardPlayContext = {
	state: GameState
	ps: PlayerState
	cardIdx: number
}

type DevCardPlayFn = (ctx: { state: GameState; ps: PlayerState }) => Result<GameState, AppError>

function devCardActionName(expectedType: DevCardType): string {
	return expectedType === "knight" ? "activate_knight" : `play_${expectedType}`
}

/** Throws if can play dev card is not satisfied. */
export function assertCanPlayDevCard(
	state: GameState,
	playerId: string,
	cardId: string,
	expectedType: DevCardType,
): Result<DevCardPlayContext, AppError> {
	const action = devCardActionName(expectedType)
	const turn =
		expectedType === "knight"
			? assertPlayingTurnBase(state, playerId, action)
			: assertPostRollPlayingTurn(state, playerId, action)
	if (Result.isError(turn)) return Result.err(turn.error)

	if (expectedType === "knight" && state.roadBuildingPending?.userId === playerId) {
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

	const { ps } = turn.value
	const cardIdx = ps.devCards.findIndex(c => c.id === cardId && c.playable)
	if (cardIdx < 0) {
		return Result.err(
			invalidActionError({
				action,
				reason: "No playable card",
				phase: state.phase,
			}),
		)
	}
	const card = ps.devCards[cardIdx]!
	if (card.type !== expectedType) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Card type mismatch",
				phase: state.phase,
			}),
		)
	}

	return Result.ok({ state, ps, cardIdx })
}

/** With played dev card. */
export function withPlayedDevCard(
	state: GameState,
	playerId: string,
	cardId: string,
	expectedType: DevCardType,
	play: DevCardPlayFn,
): Result<GameState, AppError> {
	const asserted = assertCanPlayDevCard(state, playerId, cardId, expectedType)
	if (Result.isError(asserted)) return Result.err(asserted.error)
	const { cardIdx, ps } = asserted.value

	const result = play({ state, ps })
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

/** Applies the `buy dev card` action to game state. */
export function handleBuyDevCard(state: GameState, playerId: string): Result<GameState, AppError> {
	return withPostRollPlayingTurn(state, playerId, "buy_dev_card", ({ state, ps }) => {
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
	})
}

/** Applies the `activate knight` action to game state. */
export function handleActivateKnight(
	state: GameState,
	playerId: string,
	cardId: string,
): Result<GameState, AppError> {
	return withPlayedDevCard(state, playerId, cardId, "knight", ({ state: s }) => {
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

/** Applies the `play year of plenty` action to game state. */
export function handlePlayYearOfPlenty(
	state: GameState,
	playerId: string,
	cardId: string,
	resources: [Resource, Resource],
): Result<GameState, AppError> {
	return withPlayedDevCard(state, playerId, cardId, "year_of_plenty", ({ state: s }) => {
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

/** Applies the `play monopoly` action to game state. */
export function handlePlayMonopoly(
	state: GameState,
	playerId: string,
	cardId: string,
	resource: Resource,
): Result<GameState, AppError> {
	return withPlayedDevCard(state, playerId, cardId, "monopoly", ({ state: s }) => {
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
