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
import {
	addResources,
	creditBank,
	hasResources,
	RESOURCES,
	subtractResources,
	type Resource,
} from "../types"
import { appendLog, toResourceRecord } from "./game-log"
import { getCurrentPlayer, getPlayerState, type GameState } from "./types"

function moveRobber(state: GameState, hexId: number): GameState {
	if (!state.board) return state
	return {
		...state,
		board: { ...state.board, robberHexId: hexId },
	}
}

function stealFromPlayer(
	state: GameState,
	thiefId: string,
	victimId?: string,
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
	thiefId: string,
	hexId: number,
	stealFrom?: string,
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
	playerId: string,
	hexId: number,
	stealFrom?: string,
): Result<GameState, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	if (getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!(state.pendingRobberMove ?? false)) {
		return Result.err(
			invalidActionError({
				action: "move_robber",
				reason: "No robber move pending",
				phase: state.phase,
			}),
		)
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action: "move_robber",
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}
	if (!state.board || hexId === state.board.robberHexId) {
		return Result.err(
			invalidActionError({ action: "move_robber", reason: "Invalid hex", phase: state.phase }),
		)
	}

	let next = finalizeRobberMove(state, playerId, hexId, stealFrom)
	next = { ...next, pendingRobberMove: false }
	return Result.ok(next)
}

/** Applies the `discard` action to game state. */
export function handleDiscard(
	state: GameState,
	playerId: string,
	cards: Record<Resource, number>,
): Result<GameState, WrongPhaseError | InvalidActionError | InsufficientResourcesError> {
	if (!state.pendingDiscard.includes(playerId)) {
		return Result.err(
			invalidActionError({ action: "discard", reason: "Not required", phase: state.phase }),
		)
	}
	const ps = getPlayerState(state, playerId)
	if (!ps)
		return Result.err(
			invalidActionError({ action: "discard", reason: "Player not found", phase: state.phase }),
		)

	const total = Object.values(cards).reduce((a, b) => a + b, 0)
	const handTotal = Object.values(ps.hand).reduce((a, b) => a + b, 0)
	const required = Math.floor(handTotal / 2)
	if (total !== required) {
		return Result.err(
			invalidActionError({
				action: "discard",
				reason: `Must discard ${required}`,
				phase: state.phase,
			}),
		)
	}
	if (!hasResources(ps.hand, cards)) {
		return Result.err(insufficientResourcesError(cards, ps.hand))
	}

	const playerStates = state.playerStates.map(p =>
		p.userId === playerId ? { ...p, hand: subtractResources(p.hand, cards) } : p,
	)
	const pendingDiscard = state.pendingDiscard.filter(id => id !== playerId)
	const next = appendLog(
		{
			...state,
			playerStates,
			pendingDiscard,
			bankStock: creditBank(state.bankStock, cards),
		},
		{ kind: "discarded", userId: playerId, resources: toResourceRecord(cards) },
	)
	return Result.ok(next)
}
