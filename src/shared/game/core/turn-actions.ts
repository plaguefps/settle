import type { GameState } from "@/shared/game/protocol/state/game"
import { Effect } from "effect"
import { InvalidActionError, NotYourTurnError, WrongPhaseError } from "@/shared/errors/game"
import { appendLog, toResourceRecord } from "@/shared/game/core/game-log"
import { assertCanCompleteTurn, robberBlocksTurnActions } from "@/shared/game/core/playing-turn"
import { getCurrentPlayer } from "@/shared/game/core/state-types"
import { advanceTurnAfterPlayerEnd } from "@/shared/game/core/turn-flow"
import { rollDice } from "@/shared/game/dice"
import { applyDiceProduction, resourceCountInRecord } from "@/shared/game/rules/bank-production"
import { beginDiscardPhase, withActionTimer } from "@/shared/game/turn-timer"

/** Applies the `roll dice` action to game state. */
export function handleRollDice(state: GameState, playerId: string) {
	return Effect.gen(function* () {
		if (state.phase !== "playing") {
			return yield* new WrongPhaseError({ expected: "playing", actual: state.phase })
		}
		const current = getCurrentPlayer(state)
		if (!current || current.userId !== playerId) {
			return yield* new NotYourTurnError({ playerId })
		}
		if (state.hasRolled) {
			return yield* new InvalidActionError({
				action: "roll_dice",
				reason: "Already rolled",
				phase: state.phase,
			})
		}
		if (state.pendingDiscard.length > 0) {
			return yield* new InvalidActionError({
				action: "roll_dice",
				reason: "Pending discards",
				phase: state.phase,
			})
		}
		const robberBlocked = robberBlocksTurnActions(state)
		if (robberBlocked) {
			return yield* new InvalidActionError({
				action: "roll_dice",
				reason: robberBlocked,
				phase: state.phase,
			})
		}

		const dice = rollDice()
		const total = dice[0] + dice[1]

		let next: GameState = {
			...state,
			lastDice: dice,
			hasRolled: true,
			hasBuiltThisTurn: false,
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
			return next
		}

		const {
			state: afterProd,
			grants,
			hadShortfall,
			robberBlockedHexIds,
			hexProductions,
		} = applyDiceProduction(next, total)
		next = afterProd
		for (const hexId of robberBlockedHexIds) {
			next = appendLog(next, { kind: "robber_blocked_production", hexId })
		}
		for (const { hexId, grants: hexGrants } of hexProductions) {
			next = appendLog(next, { kind: "hex_produced", hexId, grants: hexGrants })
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
		return withActionTimer(next)
	})
}

/** Applies the `end turn` action to game state. */
export function handleEndTurn(state: GameState, playerId: string) {
	return assertCanCompleteTurn(state, playerId, "end_turn").pipe(
		Effect.as(advanceTurnAfterPlayerEnd(state, playerId)),
	)
}
