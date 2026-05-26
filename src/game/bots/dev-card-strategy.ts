import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { buildBotView } from "@/game/bots/bot-view"
import { scoreAfterSimulatedAction } from "@/game/bots/evaluate-position"
import { pickMonopolyResource } from "@/game/bots/trade-strategy"
import { getPlayersOnHex } from "@/game/rules/validators"
import { listBuildableRoadEdges } from "@/game/rules/validators"
import { applyAction } from "@/game/state/apply-action"
import { toPublicState } from "@/game/state/types"
import { pickAutoRobberHex, scoreRobberHexImpact } from "@/game/turn-timer"
import { RESOURCES } from "@/game/types"

export function pickKnightAction(state: GameState, botId: string, cardId: string): GameAction {
	void state
	void botId
	return { type: "activate_knight", cardId }
}

export function pickRobberAction(state: GameState, botId: string): GameAction | null {
	const hexId = pickAutoRobberHex(state)
	if (hexId == null) return null
	const stealFrom = pickStealTarget(state, hexId, botId)
	return { type: "move_robber", hexId, stealFrom }
}

/** Uses public resource counts only (fair). */
function pickStealTarget(state: GameState, hexId: number, thiefId: string): string | undefined {
	const opponents = getPlayersOnHex(state, hexId).filter(o => o.playerId !== thiefId)
	if (opponents.length === 0) return undefined

	const publicPlayers = toPublicState(state, thiefId).playerStates
	let best = opponents[0]!.playerId
	let bestCount = 0
	for (const opp of opponents) {
		const pub = publicPlayers.find(p => p.userId === opp.playerId)
		const count = pub?.resourceCount ?? 0
		if (count > bestCount) {
			bestCount = count
			best = opp.playerId
		}
	}
	return bestCount > 0 ? best : opponents[0]!.playerId
}

export function pickMonopolyAction(state: GameState, botId: string, cardId: string): GameAction {
	const view = buildBotView(state, botId)
	const resource = view ? pickMonopolyResource(view) : RESOURCES[0]!
	return { type: "play_monopoly", cardId, resource }
}

export function pickYearOfPlentyAction(
	state: GameState,
	botId: string,
	cardId: string,
): GameAction | null {
	const view = buildBotView(state, botId)
	if (!view) return null

	let best: GameAction | null = null
	let bestScore = -Infinity

	for (const r1 of RESOURCES) {
		for (const r2 of RESOURCES) {
			if ((state.bankStock[r1] ?? 0) < 1 || (state.bankStock[r2] ?? 0) < 1) continue
			const action: GameAction = {
				type: "play_year_of_plenty",
				cardId,
				resources: [r1, r2],
			}
			const sim = applyAction(structuredClone(state), action, botId)
			if (Result.isError(sim)) continue
			const score = scoreAfterSimulatedAction(view, sim.value, botId)
			if (score > bestScore) {
				bestScore = score
				best = action
			}
		}
	}
	return best
}

export function pickRoadBuildingAction(
	state: GameState,
	botId: string,
	cardId: string,
): GameAction | null {
	const edges = listBuildableRoadEdges(state, botId)
	if (edges.length === 0) return null
	return { type: "play_road_building", cardId, edgeId: edges[0]! }
}

export function shouldPlayKnightBeforeRoll(state: GameState, botId: string): boolean {
	const hexId = pickAutoRobberHex(state)
	if (hexId == null) return false
	const score = scoreRobberHexImpact(state, hexId, botId)
	return score != null && score > 20
}
