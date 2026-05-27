import { Result } from "better-result"
import {
	invalidActionError,
	type InvalidActionError,
	type NotYourTurnError,
	notYourTurnError,
	type WrongPhaseError,
	wrongPhaseError,
} from "@/errors/game"
import { rollTwoDice } from "../dice"
import { applyDiceProduction, resourceCountInRecord } from "../rules/bank-production"
import { beginDiscardPhase, withActionTimer } from "../turn-timer"
import { appendLog, toResourceRecord } from "./game-log"
import { advanceTurnAfterPlayerEnd } from "./turn-flow"
import { getCurrentPlayer, type GameState } from "./types"

export function handleRollDice(
	state: GameState,
	playerId: string,
): Result<GameState, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const current = getCurrentPlayer(state)
	if (!current || current.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (state.hasRolled) {
		return Result.err(
			invalidActionError({ action: "roll_dice", reason: "Already rolled", phase: state.phase }),
		)
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action: "roll_dice",
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}

	const dice = rollTwoDice()
	const total = dice[0] + dice[1]

	let next: GameState = {
		...state,
		lastDice: dice,
		hasRolled: true,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
	}

	next = appendLog(next, { kind: "rolled", userId: playerId, dice })

	if (total === 7) {
		const toDiscard: string[] = []
		for (const p of next.playerStates) {
			const count = Object.values(p.hand).reduce((a, b) => a + b, 0)
			if (count > 7) toDiscard.push(p.userId)
		}
		next = { ...next, pendingDiscard: toDiscard, pendingRobberMove: true }
		next = withActionTimer(next)
		if (toDiscard.length > 0) {
			next = beginDiscardPhase(next)
		}
		return Result.ok(next)
	}

	const {
		state: afterProd,
		grants,
		hadShortfall,
		robberBlockedHexIds,
	} = applyDiceProduction(next, total)
	next = afterProd
	for (const hexId of robberBlockedHexIds) {
		next = appendLog(next, { kind: "robber_blocked_production", hexId })
	}
	if (hadShortfall) {
		next = appendLog(next, { kind: "insufficient_stock" })
	}
	for (const [grantPlayerId, resources] of grants) {
		if (resourceCountInRecord(resources) > 0) {
			next = appendLog(next, {
				kind: "got_resources",
				userId: grantPlayerId,
				resources: toResourceRecord(resources),
				source: "dice",
			})
		}
	}
	return Result.ok(withActionTimer(next))
}

export function handleEndTurn(
	state: GameState,
	playerId: string,
): Result<GameState, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const current = getCurrentPlayer(state)
	if (!current || current.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!state.hasRolled) {
		return Result.err(
			invalidActionError({ action: "end_turn", reason: "Must roll first", phase: state.phase }),
		)
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action: "end_turn",
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}
	if (state.pendingRobberMove ?? false) {
		return Result.err(
			invalidActionError({
				action: "end_turn",
				reason: "Must move robber",
				phase: state.phase,
			}),
		)
	}
	if (state.roadBuildingPending?.userId === playerId) {
		return Result.err(
			invalidActionError({
				action: "end_turn",
				reason: "Must build Road Building roads",
				phase: state.phase,
			}),
		)
	}

	return Result.ok(advanceTurnAfterPlayerEnd(state, playerId))
}
