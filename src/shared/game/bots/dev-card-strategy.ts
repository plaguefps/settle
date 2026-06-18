import type { GameAction } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { DevCardId, UserId } from "@/shared/types/ids"
import { buildBotView } from "@/shared/game/bots/bot-view"
import { pickMonopolyResource } from "@/shared/game/bots/trade-strategy"
import { getPlayersOnHex } from "@/shared/game/building/validators"
import { listBuildableRoadEdges } from "@/shared/game/building/validators"
import { toPublicState } from "@/shared/game/core/state-types"
import { pickAutoRobberHex } from "@/shared/game/turn-timer"
import { RESOURCES } from "@/shared/game/types"
import { playerIdToUserId, userIdToPlayerId } from "@/shared/types/ids"

/** Selects knight action. */
export function pickKnightAction(state: GameState, botId: UserId, cardId: DevCardId): GameAction {
	void state
	void botId
	return { type: "activate_knight", cardId }
}

/** Selects robber action. */
export function pickRobberAction(state: GameState, botId: UserId): GameAction | null {
	const hexId = pickAutoRobberHex(state)
	if (hexId == null) return null
	const stealFrom = pickStealTarget(state, hexId, botId)
	return { type: "move_robber", hexId, stealFrom }
}

/** Uses public resource counts only (fair). */
function pickStealTarget(state: GameState, hexId: number, thiefId: UserId): UserId | undefined {
	const thiefBoardId = userIdToPlayerId(thiefId)
	const opponents = getPlayersOnHex(state, hexId).filter(o => o.playerId !== thiefBoardId)
	if (opponents.length === 0) return undefined

	const publicPlayers = toPublicState(state).playerStates
	let best = opponents[0]!.playerId
	let bestCount = 0
	for (const opp of opponents) {
		const userId = playerIdToUserId(opp.playerId)
		const pub = publicPlayers.find(p => p.userId === userId)
		const count = pub?.resourceCount ?? 0
		if (count > bestCount) {
			bestCount = count
			best = opp.playerId
		}
	}
	return bestCount > 0 ? playerIdToUserId(best) : playerIdToUserId(opponents[0]!.playerId)
}

/** Selects monopoly action. */
export function pickMonopolyAction(state: GameState, botId: UserId, cardId: DevCardId): GameAction {
	const view = buildBotView(state, botId)
	const resource = view ? pickMonopolyResource(view) : RESOURCES[0]!
	return { type: "play_monopoly", cardId, resource }
}

/** Bank-stock filter only; scored once in `chooseHighestScoredAction`. */
export function enumerateYearOfPlentyActions(state: GameState, cardId: DevCardId): GameAction[] {
	const actions: GameAction[] = []
	for (const r1 of RESOURCES) {
		for (const r2 of RESOURCES) {
			if ((state.bankStock[r1] ?? 0) < 1 || (state.bankStock[r2] ?? 0) < 1) continue
			actions.push({
				type: "play_year_of_plenty",
				cardId,
				resources: [r1, r2],
			})
		}
	}
	return actions
}

/** Selects road building action. */
export function pickRoadBuildingAction(
	state: GameState,
	botId: UserId,
	cardId: DevCardId,
): GameAction | null {
	const edges = listBuildableRoadEdges(state, botId)
	if (edges.length === 0) return null
	return { type: "play_road_building", cardId, edgeId: edges[0]! }
}
