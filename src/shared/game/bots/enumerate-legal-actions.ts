import type { GameAction } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { bankTradeEnablesBuild } from "@/shared/game/bots/action-scoring"
import { buildBotView } from "@/shared/game/bots/bot-view"
import {
	pickMonopolyAction,
	pickRobberAction,
	pickRoadBuildingAction,
	enumerateYearOfPlentyActions,
} from "@/shared/game/bots/dev-card-strategy"
import { canBotAutoEndTurn } from "@/shared/game/bots/playing-blockers"
import { enumeratePlayerTradeOffers } from "@/shared/game/bots/trade-strategy"
import {
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
} from "@/shared/game/building/validators"
import { canRollDice, hasPendingDiscards } from "@/shared/game/core/playing-turn"
import { getCurrentPlayer, getPlayerState } from "@/shared/game/core/state-types"
import { getPlayerPortAccess, validateBankTrade } from "@/shared/game/trading/trade"
import { pickAutoDiscardCards } from "@/shared/game/turn-timer"
import {
	BUILD_COSTS,
	RESOURCES,
	hasResources,
	type Resource,
	type ResourceHand,
} from "@/shared/game/types"
import { userIdToPlayerId } from "@/shared/types/ids"

function listUpgradeableCities(state: GameState, playerId: UserId): number[] {
	const boardPlayerId = userIdToPlayerId(playerId)
	return state.buildings
		.filter(b => b.playerId === boardPlayerId && b.kind === "settlement")
		.map(b => b.intersectionId)
}

/**
 * Lists playing-turn candidates using validators and cheap checks only.
 * Legality for edge cases is confirmed once during scoring via `simulateBotAction`.
 */
export function enumeratePlayingTurnActions(state: GameState, botId: UserId): GameAction[] {
	const actions: GameAction[] = []
	const ps = getPlayerState(state, botId)
	if (!ps || getCurrentPlayer(state)?.userId !== botId) return actions
	if (hasPendingDiscards(state)) return actions
	if (state.roadBuildingPending?.userId === botId) return actions

	const view = buildBotView(state, botId)

	if (state.pendingRobberMove) {
		const robber = pickRobberAction(state, botId)
		if (robber) actions.push(robber)
		return actions
	}

	if (!state.hasRolled) {
		if (!state.devCardPlayedThisTurn) {
			for (const card of ps.devCards) {
				if (card.type === "knight" && card.playable && !card.playedThisTurn) {
					actions.push({ type: "activate_knight", cardId: card.id })
				}
			}
		}
		if (canRollDice(state, botId)) {
			actions.push({ type: "roll_dice" })
		}
		return actions
	}

	if (!state.devCardPlayedThisTurn) {
		for (const card of ps.devCards) {
			if (!card.playable || card.playedThisTurn) continue
			if (card.type === "knight") {
				actions.push({ type: "activate_knight", cardId: card.id })
			}
			if (card.type === "monopoly") {
				actions.push(pickMonopolyAction(state, botId, card.id))
			}
			if (card.type === "year_of_plenty") {
				actions.push(...enumerateYearOfPlentyActions(state, card.id))
			}
			if (card.type === "road_building") {
				const a = pickRoadBuildingAction(state, botId, card.id)
				if (a) actions.push(a)
			}
		}
	}

	for (const intersectionId of listBuildableSettlementIntersections(state, botId, false)) {
		actions.push({ type: "build_settlement", intersectionId })
	}

	for (const intersectionId of listUpgradeableCities(state, botId)) {
		actions.push({ type: "build_city", intersectionId })
	}

	for (const edgeId of listBuildableRoadEdges(state, botId)) {
		actions.push({ type: "build_road", edgeId })
	}

	if (hasResources(ps.hand, BUILD_COSTS.devCard) && state.devDeck.length > 0) {
		actions.push({ type: "buy_dev_card" })
	}

	actions.push(...enumerateBankTrades(state, botId))

	if (view) {
		actions.push(...enumeratePlayerTradeOffers(state, botId))
	}

	if (canBotAutoEndTurn(state, botId)) {
		actions.push({ type: "end_turn" })
	}

	return actions
}

/** Road-building dev card placements (may be off-turn). Validators only; scored separately. */
export function enumerateRoadBuildingPlacements(state: GameState, botId: UserId): GameAction[] {
	const pending = state.roadBuildingPending
	if (!pending || pending.userId !== botId) return []
	return listBuildableRoadEdges(state, botId).map(edgeId => ({
		type: "place_road_building" as const,
		edgeId,
	}))
}

function enumerateBankTrades(state: GameState, playerId: UserId): GameAction[] {
	const ps = getPlayerState(state, playerId)
	if (!ps) return []

	const access = getPlayerPortAccess(state, playerId)
	const trades: GameAction[] = []

	for (const receive of RESOURCES) {
		if ((state.bankStock[receive] ?? 0) < 1) continue
		for (const giveRes of RESOURCES) {
			const rate = access.special2.has(giveRes) ? 2 : access.generic3 ? 3 : 4
			const giveCount = rate
			if (ps.hand[giveRes] < giveCount) continue
			const give: Partial<ResourceHand> = { [giveRes]: giveCount }
			const receiveHand: Partial<ResourceHand> = { [receive]: 1 }
			if (validateBankTrade(state, playerId, give, receiveHand).ok) {
				trades.push({
					type: "bank_trade",
					give: { [giveRes]: giveCount } as Record<Resource, number>,
					receive: { [receive]: 1 } as Record<Resource, number>,
				})
			}
		}
	}

	return trades.filter(a => {
		if (a.type !== "bank_trade") return true
		return bankTradeEnablesBuild(state, playerId, a.give, a.receive)
	})
}

/** Enumerate discard action. */
export function enumerateDiscardAction(state: GameState, botId: UserId): GameAction | null {
	const cards = pickAutoDiscardCards(state, botId)
	if (!cards) return null
	return { type: "discard", cards }
}
