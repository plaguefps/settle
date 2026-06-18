import type { GameState, PlayerState } from "@/shared/game/protocol/state/game"
import type { RpcDomainError } from "@/shared/rpc/errors"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import { InsufficientResourcesError, InvalidActionError } from "@/shared/errors/game"
import { appendActivatedDevCard, appendLog, toResourceRecord } from "@/shared/game/core/game-log"
import {
	assertPlayingTurnBase,
	assertPostRollPlayingTurn,
	withPostRollPlayingTurn,
} from "@/shared/game/core/playing-turn"
import { updateBonuses } from "@/shared/game/core/turn-flow"
import {
	addResources,
	BUILD_COSTS,
	creditBank,
	debitBank,
	type DevCardType,
	hasResources,
	subtractResources,
	type Resource,
} from "@/shared/game/types"
import { createDevCardId } from "@/shared/types/ids"

/** Dev card play context. */
export type DevCardPlayContext = {
	state: GameState
	ps: PlayerState
	cardIdx: number
}

type DevCardPlayFn<E extends RpcDomainError = never> = (ctx: {
	state: GameState
	ps: PlayerState
}) => Effect.Effect<GameState, E>

function devCardActionName(expectedType: DevCardType): string {
	return expectedType === "knight" ? "activate_knight" : `play_${expectedType}`
}

/** Fails if can play dev card is not satisfied. */
export function assertCanPlayDevCard(
	state: GameState,
	playerId: UserId,
	cardId: string,
	expectedType: DevCardType,
) {
	const action = devCardActionName(expectedType)
	const turn =
		expectedType === "knight"
			? assertPlayingTurnBase(state, playerId, action)
			: assertPostRollPlayingTurn(state, playerId, action)

	return turn.pipe(
		Effect.flatMap(({ state: s, ps }) =>
			Effect.gen(function* () {
				if (expectedType === "knight" && s.roadBuildingPending?.userId === playerId) {
					return yield* new InvalidActionError({
						action,
						reason: "Must finish Road Building",
						phase: s.phase,
					})
				}
				if (s.devCardPlayedThisTurn) {
					return yield* new InvalidActionError({
						action,
						reason: "Already played dev card",
						phase: s.phase,
					})
				}

				const cardIdx = ps.devCards.findIndex(c => c.id === cardId && c.playable)
				if (cardIdx < 0) {
					return yield* new InvalidActionError({
						action,
						reason: "No playable card",
						phase: s.phase,
					})
				}
				const card = ps.devCards[cardIdx]!
				if (card.type !== expectedType) {
					return yield* new InvalidActionError({
						action,
						reason: "Card type mismatch",
						phase: s.phase,
					})
				}

				return { state: s, ps, cardIdx }
			}),
		),
	)
}

/** With played dev card. */
export function withPlayedDevCard<E extends RpcDomainError>(
	state: GameState,
	playerId: UserId,
	cardId: string,
	expectedType: DevCardType,
	play: DevCardPlayFn<E>,
) {
	return assertCanPlayDevCard(state, playerId, cardId, expectedType).pipe(
		Effect.flatMap(({ cardIdx, ps }) =>
			play({ state, ps }).pipe(
				Effect.map(result => ({
					...result,
					playerStates: result.playerStates.map(p => {
						if (p.userId !== playerId) return p
						const devCards = [...p.devCards]
						devCards.splice(cardIdx, 1)
						return { ...p, devCards }
					}),
					devCardPlayedThisTurn: true,
				})),
			),
		),
	)
}

/** Applies the `buy dev card` action to game state. */
export function handleBuyDevCard(state: GameState, playerId: UserId) {
	return withPostRollPlayingTurn(state, playerId, "buy_dev_card", ({ state, ps }) =>
		Effect.gen(function* () {
			if (!hasResources(ps.hand, BUILD_COSTS.devCard)) {
				return yield* new InsufficientResourcesError({
					needed: BUILD_COSTS.devCard,
					have: ps.hand,
				})
			}

			if (state.devDeck.length === 0) {
				return yield* new InvalidActionError({
					action: "buy_dev_card",
					reason: "Deck empty",
					phase: state.phase,
				})
			}

			const [card, ...rest] = state.devDeck
			const newCard = {
				id: createDevCardId(),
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
			return next
		}),
	)
}

/** Applies the `activate knight` action to game state. */
export function handleActivateKnight(state: GameState, playerId: UserId, cardId: string) {
	return withPlayedDevCard(state, playerId, cardId, "knight", ({ state: s }) =>
		Effect.gen(function* () {
			if (!s.board) {
				return yield* new InvalidActionError({
					action: "activate_knight",
					reason: "No board",
					phase: s.phase,
				})
			}
			let next = appendActivatedDevCard(s, playerId, "knight")
			next = {
				...next,
				pendingRobberMove: true,
				playerStates: next.playerStates.map(p =>
					p.userId === playerId ? { ...p, knightsPlayed: p.knightsPlayed + 1 } : p,
				),
			}
			next = updateBonuses(next)
			return next
		}),
	)
}

/** Applies the `play year of plenty` action to game state. */
export function handlePlayYearOfPlenty(
	state: GameState,
	playerId: UserId,
	cardId: string,
	resources: [Resource, Resource],
) {
	return withPlayedDevCard(state, playerId, cardId, "year_of_plenty", ({ state: s }) =>
		Effect.gen(function* () {
			for (const r of resources) {
				if ((s.bankStock[r] ?? 0) < 1) {
					return yield* new InvalidActionError({
						action: "play_year_of_plenty",
						reason: `Bank has no ${r}`,
						phase: s.phase,
					})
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
				playerStates: next.playerStates.map(p => {
					if (p.userId !== playerId) return p
					let hand = p.hand
					for (const r of resources) hand = addResources(hand, { [r]: 1 })
					return { ...p, hand }
				}),
			}
			return next
		}),
	)
}

/** Applies the `play monopoly` action to game state. */
export function handlePlayMonopoly(
	state: GameState,
	playerId: UserId,
	cardId: string,
	resource: Resource,
) {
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
			playerStates: playerStates.map(p =>
				p.userId === playerId ? { ...p, hand: addResources(p.hand, { [resource]: total }) } : p,
			),
		}
		return Effect.succeed(next)
	})
}
