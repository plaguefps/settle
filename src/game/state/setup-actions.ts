import { Result } from "better-result"
import {
	invalidActionError,
	type InsufficientPiecesError,
	type InvalidActionError,
	type NotYourTurnError,
	notYourTurnError,
	type WrongPhaseError,
	wrongPhaseError,
} from "@/errors/game"
import { resourceCountInRecord } from "../rules/bank-production"
import { initialBankStock } from "../rules/trade"
import { canBuildRoad, canBuildSettlement, productionForHex } from "../rules/validators"
import { INTERSECTION_HEXES } from "../topology/hexes"
import { withRollTimer } from "../turn-timer"
import { addResources, debitBank, type ResourceHand } from "../types"
import { appendLog, appendTurnSeparator, toResourceRecord } from "./game-log"
import { consumePiece, hasPiece, insufficientPiecesForPlayer } from "./piece-stock"
import { getPlayerState, type GameState } from "./types"

/** Setup order. */
export function setupOrder(state: GameState): number[] {
	const n = state.players.length
	const round1 =
		state.setupTurnOrder.length === n
			? state.setupTurnOrder
			: Array.from({ length: n }, (_, i) => i)
	if (state.setupRound === 1) {
		return round1
	}
	return [...round1].reverse()
}

function currentSetupPlayerIndex(state: GameState): number {
	return setupOrder(state)[state.setupStep] ?? 0
}

/** Active setup player (matches {@link toPublicState} `currentPlayerId` when indices stay in sync). */
export function getCurrentSetupPlayerUserId(state: GameState): string | null {
	if (state.phase !== "setup") return null
	return state.playerStates[currentSetupPlayerIndex(state)]?.userId ?? null
}

function assertSetupTurn(
	state: GameState,
	playerId: string,
): Result<{ order: number[]; currentIdx: number }, WrongPhaseError | NotYourTurnError> {
	if (state.phase !== "setup") {
		return Result.err(wrongPhaseError("setup", state.phase))
	}
	const currentIdx = currentSetupPlayerIndex(state)
	if (state.playerStates[currentIdx]?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	return Result.ok({ order: setupOrder(state), currentIdx })
}

function dealStartingResources(
	state: GameState,
	playerId: string,
	intersectionId: number,
): GameState {
	if (state.setupRound !== 2) return state
	const hexes = state.board?.hexes ?? []
	const touching = INTERSECTION_HEXES[intersectionId] ?? []
	const ps = getPlayerState(state, playerId)
	if (!ps) return state

	let bankStock = { ...state.bankStock }
	const granted: Partial<ResourceHand> = {}
	let hadShortfall = false

	for (const hexId of touching) {
		const terrain = hexes[hexId]?.terrain
		if (!terrain || terrain === "desert") continue
		const res = productionForHex(terrain)
		if (!res) continue
		if ((bankStock[res] ?? 0) < 1) {
			hadShortfall = true
			continue
		}
		bankStock = debitBank(bankStock, { [res]: 1 })
		granted[res] = (granted[res] ?? 0) + 1
	}

	let next: GameState = {
		...state,
		bankStock,
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? { ...p, hand: addResources(p.hand, granted) } : p,
		),
	}
	if (hadShortfall) {
		next = appendLog(next, { kind: "insufficient_stock" })
	}
	if (resourceCountInRecord(granted) > 0) {
		next = appendLog(next, {
			kind: "got_resources",
			userId: playerId,
			resources: toResourceRecord(granted),
			source: "setup",
		})
	}
	return next
}

/** Applies the `setup build settlement` action to game state. */
export function handleSetupBuildSettlement(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<
	GameState,
	WrongPhaseError | NotYourTurnError | InvalidActionError | InsufficientPiecesError
> {
	const turn = assertSetupTurn(state, playerId)
	if (Result.isError(turn)) return Result.err(turn.error)

	if (state.setupPendingIntersection !== null) {
		return Result.err(
			invalidActionError({
				action: "setup_build_settlement",
				reason: "Build your road first",
				phase: state.phase,
			}),
		)
	}

	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!hasPiece(ps, "settlement")) {
		return Result.err(insufficientPiecesForPlayer("settlement", ps))
	}

	const settlementCheck = canBuildSettlement(state, intersectionId, playerId, true)
	if (Result.isError(settlementCheck)) {
		return Result.err(
			invalidActionError({
				action: "setup_build_settlement",
				reason: settlementCheck.error.reason,
				phase: state.phase,
			}),
		)
	}

	let next: GameState = {
		...state,
		buildings: [...state.buildings, { intersectionId, playerId, kind: "settlement" as const }],
		setupPendingIntersection: intersectionId,
		currentPlayerIndex: turn.value.currentIdx,
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? consumePiece(p, "settlement") : p,
		),
	}
	next = appendLog(next, { kind: "built", userId: playerId, piece: "settlement" })

	if (state.setupRound === 2) {
		next = dealStartingResources(next, playerId, intersectionId)
	}

	return Result.ok(next)
}

/** Applies the `setup build road` action to game state. */
export function handleSetupBuildRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<
	GameState,
	WrongPhaseError | NotYourTurnError | InvalidActionError | InsufficientPiecesError
> {
	const turn = assertSetupTurn(state, playerId)
	if (Result.isError(turn)) return Result.err(turn.error)

	const intersectionId = state.setupPendingIntersection
	if (intersectionId === null) {
		return Result.err(
			invalidActionError({
				action: "setup_build_road",
				reason: "Build a settlement first",
				phase: state.phase,
			}),
		)
	}

	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!hasPiece(ps, "road")) {
		return Result.err(insufficientPiecesForPlayer("road", ps))
	}

	const roadCheck = canBuildRoad(state, edgeId, playerId, true, intersectionId)
	if (Result.isError(roadCheck)) {
		return Result.err(
			invalidActionError({
				action: "setup_build_road",
				reason: roadCheck.error.reason,
				phase: state.phase,
			}),
		)
	}

	let next: GameState = {
		...state,
		roads: [...state.roads, { edgeId, playerId }],
		setupPendingIntersection: null,
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? consumePiece(p, "road") : p,
		),
	}

	const n = state.players.length
	let nextStep = state.setupStep + 1
	let nextRound = state.setupRound!

	if (nextStep >= n) {
		if (nextRound === 1) {
			nextRound = 2
			nextStep = 0
		} else {
			if (nextStep + 1 >= n) {
				const firstPlayer = next.setupTurnOrder[0] ?? 0
				let finished = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
				finished = appendTurnSeparator(finished)
				return Result.ok(
					withRollTimer({
						...finished,
						phase: "playing",
						setupRound: null,
						setupStep: 0,
						setupPendingIntersection: null,
						currentPlayerIndex: firstPlayer,
						hasRolled: false,
						bankStock: finished.bankStock ?? initialBankStock(),
					}),
				)
			}
			nextStep = 0
		}
	}

	let stepped: GameState = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
	stepped = appendTurnSeparator(stepped)
	stepped = {
		...stepped,
		setupRound: nextRound as 1 | 2,
		setupStep: nextStep,
	}

	return Result.ok({
		...stepped,
		currentPlayerIndex: currentSetupPlayerIndex(stepped),
	})
}
