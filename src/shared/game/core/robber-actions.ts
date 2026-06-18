import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import {
	InsufficientResourcesError,
	InvalidActionError,
	NotYourTurnError,
	WrongPhaseError,
} from "@/shared/errors/game"
import { appendLog, toResourceRecord } from "@/shared/game/core/game-log"
import { getCurrentPlayer, getPlayerState } from "@/shared/game/core/state-types"
import {
	addResources,
	creditBank,
	hasResources,
	RESOURCES,
	subtractResources,
	type Resource,
	type ResourceHand,
} from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

function moveRobber(state: GameState, hexId: number): GameState {
	if (!state.board) return state
	return {
		...state,
		board: { ...state.board, robberHexId: hexId },
	}
}

function stealFromPlayer(
	state: GameState,
	thiefId: UserId,
	victimId?: UserId,
): { state: GameState; stolen?: Resource } {
	if (!victimId || victimId === thiefId) return { state }
	const victim = getPlayerState(state, victimId)
	if (!victim) return { state }

	const cards: Resource[] = []
	for (const r of RESOURCES) {
		for (let i = 0; i < victim.hand[r]; i++) cards.push(r)
	}
	if (cards.length === 0) return { state }

	const stolen = cards[Math.floor(Math.random() * cards.length)]!
	return {
		stolen,
		state: {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === victimId) return { ...p, hand: subtractResources(p.hand, { [stolen]: 1 }) }
				if (p.userId === thiefId) return { ...p, hand: addResources(p.hand, { [stolen]: 1 }) }
				return p
			}),
		},
	}
}

function finalizeRobberMove(
	state: GameState,
	thiefId: UserId,
	hexId: number,
	stealFrom?: UserId,
): GameState {
	let next = moveRobber(state, hexId)
	const { state: afterSteal, stolen } = stealFromPlayer(next, thiefId, stealFrom)
	next = appendLog(afterSteal, { kind: "moved_robber", userId: thiefId, hexId })
	if (stealFrom && stolen) {
		next = appendLog(next, {
			kind: "stole",
			source: "robber",
			thiefId,
			victimId: stealFrom,
			resource: stolen,
		})
	}
	return next
}

/** Applies the `move robber` action to game state. */
export function handleMoveRobber(
	state: GameState,
	playerId: UserId,
	hexId: number,
	stealFrom?: UserId,
) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") {
			return yield* new WrongPhaseError({ expected: "playing", actual: state.phase })
		}
		if (getCurrentPlayer(state)?.userId !== playerId) {
			return yield* new NotYourTurnError({ playerId: userIdToPlayerId(playerId) })
		}
		if (!(state.pendingRobberMove ?? false)) {
			return yield* new InvalidActionError({
				action: "move_robber",
				reason: "No robber move pending",
				phase: state.phase,
			})
		}
		if (state.pendingDiscard.length > 0) {
			return yield* new InvalidActionError({
				action: "move_robber",
				reason: "Pending discards",
				phase: state.phase,
			})
		}
		if (!state.board || hexId === state.board.robberHexId) {
			return yield* new InvalidActionError({
				action: "move_robber",
				reason: "Invalid hex",
				phase: state.phase,
			})
		}

		let next = finalizeRobberMove(state, playerId, hexId, stealFrom)
		next = { ...next, pendingRobberMove: false }
		return next
	})
}

/** Applies the `discard` action to game state. */
export function handleDiscard(state: GameState, playerId: UserId, cards: Partial<ResourceHand>) {
	return Effect.gen(function* () {
		if (!state.pendingDiscard.includes(playerId)) {
			return yield* new InvalidActionError({
				action: "discard",
				reason: "Not required",
				phase: state.phase,
			})
		}
		const ps = getPlayerState(state, playerId)
		if (!ps) {
			return yield* new InvalidActionError({
				action: "discard",
				reason: "Player not found",
				phase: state.phase,
			})
		}

		const total = Object.values(cards).reduce((a, b) => a + b, 0)
		const handTotal = Object.values(ps.hand).reduce((a, b) => a + b, 0)
		const required = Math.floor(handTotal / 2)
		if (total !== required) {
			return yield* new InvalidActionError({
				action: "discard",
				reason: `Must discard ${required}`,
				phase: state.phase,
			})
		}
		if (!hasResources(ps.hand, cards)) {
			return yield* new InsufficientResourcesError({ needed: cards, have: ps.hand })
		}

		const playerStates = state.playerStates.map(p =>
			p.userId === playerId ? { ...p, hand: subtractResources(p.hand, cards) } : p,
		)
		const pendingDiscard = state.pendingDiscard.filter(id => id !== playerId)
		return appendLog(
			{
				...state,
				playerStates,
				pendingDiscard,
				bankStock: creditBank(state.bankStock, cards),
			},
			{ kind: "discarded", userId: playerId, resources: toResourceRecord(cards) },
		)
	})
}
