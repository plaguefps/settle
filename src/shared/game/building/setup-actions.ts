import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { Effect } from "effect"
import {
	InvalidActionError,
	InsufficientPiecesError,
	NotYourTurnError,
	WrongPhaseError,
} from "@/shared/errors/game"
import {
	canBuildRoad,
	canBuildSettlement,
	productionForHex,
} from "@/shared/game/building/validators"
import { appendLog, appendTurnSeparator, toResourceRecord } from "@/shared/game/core/game-log"
import { consumePiece, hasPiece } from "@/shared/game/core/piece-stock"
import { getPlayerState } from "@/shared/game/core/state-types"
import { resourceCountInRecord } from "@/shared/game/rules/bank-production"
import { INTERSECTION_HEXES } from "@/shared/game/topology/hexes"
import { initialBankStock } from "@/shared/game/trading/trade"
import { withRollTimer } from "@/shared/game/turn-timer"
import { addResources, debitBank, type ResourceHand } from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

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
export function getCurrentSetupPlayerUserId(state: GameState): UserId | null {
	if (state.phase !== "setup") return null
	return state.playerStates[currentSetupPlayerIndex(state)]?.userId ?? null
}

function assertSetupTurn(state: GameState, playerId: UserId) {
	return Effect.gen(function* () {
		if (state.phase !== "setup") {
			return yield* new WrongPhaseError({ expected: "setup", actual: state.phase })
		}
		const currentIdx = currentSetupPlayerIndex(state)
		if (state.playerStates[currentIdx]?.userId !== playerId) {
			return yield* new NotYourTurnError({ playerId: userIdToPlayerId(playerId) })
		}
		return { order: setupOrder(state), currentIdx }
	})
}

function dealStartingResources(
	state: GameState,
	playerId: UserId,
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
	playerId: UserId,
	intersectionId: number,
) {
	return Effect.gen(function* () {
		const turn = yield* assertSetupTurn(state, playerId)
		if (state.setupPendingIntersection !== null) {
			return yield* new InvalidActionError({
				action: "setup_build_settlement",
				reason: "Build your road first",
				phase: state.phase,
			})
		}

		const ps = getPlayerState(state, playerId)
		if (!ps) {
			return yield* new NotYourTurnError({ playerId: userIdToPlayerId(playerId) })
		}
		if (!hasPiece(ps, "settlement")) {
			return yield* new InsufficientPiecesError({ piece: "settlement" })
		}

		if (!canBuildSettlement(state, intersectionId, playerId, true)) {
			return yield* new InvalidActionError({
				action: "setup_build_settlement",
				reason: "Cannot place settlement here",
				phase: state.phase,
			})
		}

		let next: GameState = {
			...state,
			buildings: [
				...state.buildings,
				{ intersectionId, playerId: userIdToPlayerId(playerId), kind: "settlement" as const },
			],
			setupPendingIntersection: intersectionId,
			currentPlayerIndex: turn.currentIdx,
			playerStates: state.playerStates.map(p =>
				p.userId === playerId ? consumePiece(p, "settlement") : p,
			),
		}
		next = appendLog(next, { kind: "built", userId: playerId, piece: "settlement" })

		if (state.setupRound === 2) {
			next = dealStartingResources(next, playerId, intersectionId)
		}

		return next
	})
}

/** Applies the `setup build road` action to game state. */
export function handleSetupBuildRoad(state: GameState, playerId: UserId, edgeId: number) {
	return Effect.gen(function* () {
		yield* assertSetupTurn(state, playerId)
		const intersectionId = state.setupPendingIntersection
		if (intersectionId === null) {
			return yield* new InvalidActionError({
				action: "setup_build_road",
				reason: "Build a settlement first",
				phase: state.phase,
			})
		}

		const ps = getPlayerState(state, playerId)
		if (!ps) {
			return yield* new NotYourTurnError({ playerId: userIdToPlayerId(playerId) })
		}
		if (!hasPiece(ps, "road")) {
			return yield* new InsufficientPiecesError({ piece: "road" })
		}

		if (!canBuildRoad(state, edgeId, playerId, true, intersectionId)) {
			return yield* new InvalidActionError({
				action: "setup_build_road",
				reason: "Cannot place road here",
				phase: state.phase,
			})
		}

		let next: GameState = {
			...state,
			roads: [...state.roads, { edgeId, playerId: userIdToPlayerId(playerId) }],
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
					return withRollTimer({
						...finished,
						phase: "playing",
						setupRound: null,
						setupStep: 0,
						setupPendingIntersection: null,
						currentPlayerIndex: firstPlayer,
						hasRolled: false,
						bankStock: finished.bankStock ?? initialBankStock(),
					})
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

		return {
			...stepped,
			currentPlayerIndex: currentSetupPlayerIndex(stepped),
		}
	})
}
