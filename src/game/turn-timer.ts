import type { GameAction } from "./protocol/messages"
import type { GameState, TurnTimerKind } from "./state/types"
import { listPlaceableRoadEdges } from "./rules/validators"
import { getPlayersOnHex } from "./rules/validators"
import { getCurrentPlayer, getPlayerState } from "./state/types"
import { emptyHand, RESOURCES, type Resource, type ResourceHand } from "./types"

export type { TurnTimerKind }

/** Ways to roll each production number on two dice (out of 36). */
const DICE_ROLL_WEIGHT: Record<number, number> = {
	2: 1,
	3: 2,
	4: 3,
	5: 4,
	6: 5,
	7: 6,
	8: 5,
	9: 4,
	10: 3,
	11: 2,
	12: 1,
}

/** Time to roll before the server auto-rolls for the active player. */
export const DICE_ROLL_TIMER_MS = 10_000

/** Time after rolling to build, trade, and resolve robber before auto-ending the turn. */
export const TURN_ACTION_TIMER_MS = 60_000

/** Time for all players to discard half their hand after a 7 is rolled. */
export const DISCARD_TIMER_MS = 30_000

/** Extra time granted after most actions during the action phase. */
export const TURN_ACTION_BONUS_MS = 10_000

/** Extra time granted when a development card is played. */
export const TURN_DEV_CARD_BONUS_MS = 30_000

const DEV_CARD_PLAY_ACTIONS = new Set<GameAction["type"]>([
	"activate_knight",
	"play_road_building",
	"play_monopoly",
	"play_year_of_plenty",
])

const TURN_TIMER_EXTEND_ACTIONS = new Set<GameAction["type"]>([
	"build_road",
	"build_settlement",
	"build_city",
	"bank_trade",
	"buy_dev_card",
	"move_robber",
])

export type AutoTurnAction =
	| { type: "roll_dice" }
	| { type: "end_turn" }
	| { type: "move_robber"; hexId: number }
	| { type: "discard"; playerId: string; cards: ResourceHand }
	| { type: "play_road_building"; playerId: string; edgeId: number; cardId: string }

export function withRollTimer(state: GameState, now = Date.now()): GameState {
	return {
		...state,
		turnRollDeadlineMs: now + DICE_ROLL_TIMER_MS,
		turnActionDeadlineMs: null,
		turnDiscardDeadlineMs: null,
		turnActionFrozenRemainingMs: null,
	}
}

export function withActionTimer(state: GameState, now = Date.now()): GameState {
	return {
		...state,
		turnRollDeadlineMs: null,
		turnActionDeadlineMs: now + TURN_ACTION_TIMER_MS,
		turnDiscardDeadlineMs: null,
		turnActionFrozenRemainingMs: null,
	}
}

export function clearTurnTimers(state: GameState): GameState {
	return {
		...state,
		turnRollDeadlineMs: null,
		turnActionDeadlineMs: null,
		turnDiscardDeadlineMs: null,
		turnActionFrozenRemainingMs: null,
	}
}

/** Freeze the action timer and start the shared discard countdown after a 7. */
export function beginDiscardPhase(state: GameState, now = Date.now()): GameState {
	if (state.pendingDiscard.length === 0) return state

	const frozen =
		state.turnActionFrozenRemainingMs ??
		(state.turnActionDeadlineMs != null
			? Math.max(0, state.turnActionDeadlineMs - now)
			: TURN_ACTION_TIMER_MS)

	return {
		...state,
		turnActionFrozenRemainingMs: frozen,
		turnActionDeadlineMs: null,
		turnDiscardDeadlineMs: now + DISCARD_TIMER_MS,
	}
}

/** Restore the action timer once every required discard is complete. */
export function resumeActionTimerAfterDiscard(state: GameState, now = Date.now()): GameState {
	if (state.pendingDiscard.length > 0) return state
	if (state.turnActionFrozenRemainingMs == null) {
		return { ...state, turnDiscardDeadlineMs: null }
	}

	return {
		...state,
		turnActionDeadlineMs: now + state.turnActionFrozenRemainingMs,
		turnActionFrozenRemainingMs: null,
		turnDiscardDeadlineMs: null,
	}
}

export function syncDiscardPhase(state: GameState, now = Date.now()): GameState {
	if (state.pendingDiscard.length > 0) {
		if (state.turnDiscardDeadlineMs == null) {
			return beginDiscardPhase(state, now)
		}
		return state
	}
	return resumeActionTimerAfterDiscard(state, now)
}

function turnTimerBonusMs(action: GameAction, stateBefore: GameState): number | null {
	if (action.type === "accept_trade") {
		const offer = stateBefore.activeTradeOffers.find(o => o.id === action.offerId)
		const current = getCurrentPlayer(stateBefore)
		if (!offer || current?.userId !== offer.fromId) return null
		return TURN_ACTION_BONUS_MS
	}
	if (DEV_CARD_PLAY_ACTIONS.has(action.type)) {
		if (action.type === "play_road_building" && stateBefore.roadBuildingPending != null) {
			return TURN_ACTION_BONUS_MS
		}
		return TURN_DEV_CARD_BONUS_MS
	}
	if (TURN_TIMER_EXTEND_ACTIONS.has(action.type)) {
		return TURN_ACTION_BONUS_MS
	}
	return null
}

export function extendActionTimer(state: GameState, bonusMs: number): GameState {
	if (state.phase !== "playing" || !state.hasRolled) return state

	if (state.turnActionFrozenRemainingMs != null) {
		return {
			...state,
			turnActionFrozenRemainingMs: state.turnActionFrozenRemainingMs + bonusMs,
		}
	}

	if (state.turnActionDeadlineMs == null) return state
	return {
		...state,
		turnActionDeadlineMs: state.turnActionDeadlineMs + bonusMs,
	}
}

export function applyTurnTimerAfterAction(
	stateAfter: GameState,
	action: GameAction,
	stateBefore: GameState,
): GameState {
	let next = stateAfter
	const bonusMs = turnTimerBonusMs(action, stateBefore)
	if (bonusMs != null) {
		next = extendActionTimer(next, bonusMs)
	}
	return syncDiscardPhase(next)
}

export function getTurnTimerKind(state: GameState): TurnTimerKind | null {
	if (state.phase !== "playing") return null
	if (state.pendingDiscard.length > 0 && state.turnDiscardDeadlineMs != null) {
		return "discard"
	}
	if (!state.hasRolled) return "roll"
	if (state.turnActionDeadlineMs != null) return "action"
	return null
}

export function getTurnTimerDeadline(state: GameState): number | null {
	const kind = getTurnTimerKind(state)
	if (!kind) return null
	if (kind === "roll") return state.turnRollDeadlineMs
	if (kind === "discard") return state.turnDiscardDeadlineMs
	return state.turnActionDeadlineMs
}

export function autoTurnActionPlayerId(state: GameState, action: AutoTurnAction): string | null {
	if (action.type === "discard" || action.type === "play_road_building") {
		return action.playerId
	}
	return getCurrentPlayer(state)?.userId ?? null
}

/** Pick the next resource to discard: largest stack first, then RESOURCES order on ties. */
export function pickNextBalancedDiscardResource(remaining: ResourceHand): Resource | null {
	let best: Resource | null = null
	let bestCount = 0
	for (const resource of RESOURCES) {
		const count = remaining[resource]
		if (count > bestCount) {
			bestCount = count
			best = resource
		}
	}
	return best
}

/** Discard half (rounded down), trimming the largest stacks and using RESOURCES order on ties. */
export function pickAutoDiscardCards(state: GameState, playerId: string): ResourceHand | null {
	if (!state.pendingDiscard.includes(playerId)) return null
	const ps = getPlayerState(state, playerId)
	if (!ps) return null

	const total = RESOURCES.reduce((sum, r) => sum + ps.hand[r], 0)
	const required = Math.floor(total / 2)
	if (required <= 0) return emptyHand()

	const remaining = { ...ps.hand }
	const cards = emptyHand()
	for (let i = 0; i < required; i++) {
		const resource = pickNextBalancedDiscardResource(remaining)
		if (!resource) break
		cards[resource] += 1
		remaining[resource] -= 1
	}
	return cards
}

export function pickAutoRoadBuildingAction(state: GameState): AutoTurnAction | null {
	const pending = state.roadBuildingPending
	if (!pending) return null

	const edges = listPlaceableRoadEdges(state, pending.userId)
	if (edges.length === 0) return null

	const cardId =
		getPlayerState(state, pending.userId)?.devCards.find(
			c => c.type === "road_building" && c.playable,
		)?.id ?? "auto"

	return {
		type: "play_road_building",
		playerId: pending.userId,
		edgeId: edges[0]!,
		cardId,
	}
}

export function diceRollWeight(number: number | null): number {
	if (number == null) return 0
	return DICE_ROLL_WEIGHT[number] ?? 0
}

/**
 * Higher = better robber target: likely roll × opponent count × their production value.
 * Returns null when the hex is illegal or only the active player occupies it.
 */
export function scoreRobberHexImpact(
	state: GameState,
	hexId: number,
	thiefId: string,
): number | null {
	const board = state.board
	if (!board || hexId === board.robberHexId) return null

	const weight = diceRollWeight(board.hexes[hexId]?.number ?? null)
	if (weight === 0) return null

	const opponents = getPlayersOnHex(state, hexId).filter(o => o.playerId !== thiefId)
	if (opponents.length === 0) return null

	const production = opponents.reduce((sum, o) => sum + o.amount, 0)
	return weight * opponents.length * production
}

/** Best hex to block: high roll odds, multiple opponents, excluding the active player. */
export function pickAutoRobberHex(state: GameState): number | null {
	const thiefId = getCurrentPlayer(state)?.userId
	const board = state.board
	if (!thiefId || !board) return null

	let bestHex: number | null = null
	let bestScore = -1

	for (let hexId = 0; hexId < board.hexes.length; hexId++) {
		const score = scoreRobberHexImpact(state, hexId, thiefId)
		if (score == null || score <= bestScore) continue
		bestScore = score
		bestHex = hexId
	}

	if (bestHex != null) return bestHex

	for (let hexId = 0; hexId < board.hexes.length; hexId++) {
		if (hexId !== board.robberHexId) return hexId
	}
	return null
}

export function canAutoEndTurn(state: GameState): boolean {
	if (state.phase !== "playing" || !state.hasRolled) return false
	if (state.pendingDiscard.length > 0) return false
	if (state.pendingRobberMove) return false
	if (state.roadBuildingPending != null) return false
	return Boolean(getCurrentPlayer(state))
}

export function autoTurnAction(state: GameState): AutoTurnAction | null {
	const current = getCurrentPlayer(state)
	if (!current || state.phase !== "playing") return null

	if (state.pendingDiscard.length > 0) {
		const playerId = state.pendingDiscard[0]!
		const cards = pickAutoDiscardCards(state, playerId)
		if (!cards) return null
		return { type: "discard", playerId, cards }
	}

	const roadAction = pickAutoRoadBuildingAction(state)
	if (roadAction) return roadAction

	if (!state.hasRolled) {
		return { type: "roll_dice" }
	}

	if (state.pendingRobberMove) {
		const hexId = pickAutoRobberHex(state)
		if (hexId == null) return null
		return { type: "move_robber", hexId }
	}

	if (canAutoEndTurn(state)) {
		return { type: "end_turn" }
	}

	return null
}
