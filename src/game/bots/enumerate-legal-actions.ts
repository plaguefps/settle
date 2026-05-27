import type { GameAction } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { bankTradeEnablesBuild } from "@/game/bots/action-scoring"
import { buildBotView } from "@/game/bots/bot-view"
import {
	pickMonopolyAction,
	pickRobberAction,
	pickRoadBuildingAction,
	pickYearOfPlentyAction,
} from "@/game/bots/dev-card-strategy"
import { isLegalBotAction } from "@/game/bots/simulate-action"
import { pickPlayerTradeOffer } from "@/game/bots/trade-strategy"
import { getPlayerPortAccess, validateBankTrade } from "@/game/rules/trade"
import {
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
} from "@/game/rules/validators"
import { getCurrentPlayer, getPlayerState } from "@/game/state/types"
import { canAutoEndTurn } from "@/game/turn-timer"
import { pickAutoDiscardCards } from "@/game/turn-timer"
import {
	BUILD_COSTS,
	RESOURCES,
	hasResources,
	type Resource,
	type ResourceHand,
} from "@/game/types"

function listUpgradeableCities(state: GameState, playerId: string): number[] {
	return state.buildings
		.filter(b => b.playerId === playerId && b.kind === "settlement")
		.map(b => b.intersectionId)
}

export function enumeratePlayingTurnActions(state: GameState, botId: string): GameAction[] {
	const actions: GameAction[] = []
	const ps = getPlayerState(state, botId)
	if (!ps || getCurrentPlayer(state)?.userId !== botId) return actions

	const view = buildBotView(state, botId)

	if (!state.hasRolled) {
		for (const card of ps.devCards) {
			if (card.type === "knight" && card.playable && !card.playedThisTurn) {
				const a: GameAction = { type: "activate_knight", cardId: card.id }
				if (isLegalBotAction(state, a, botId)) actions.push(a)
			}
		}
		const roll: GameAction = { type: "roll_dice" }
		if (isLegalBotAction(state, roll, botId)) actions.push(roll)
		return actions
	}

	if (state.pendingRobberMove) {
		const robber = pickRobberAction(state, botId)
		if (robber && isLegalBotAction(state, robber, botId)) actions.push(robber)
		return actions
	}

	if (state.roadBuildingPending?.userId === botId) {
		for (const edgeId of listBuildableRoadEdges(state, botId)) {
			const a: GameAction = { type: "place_road_building", edgeId }
			if (isLegalBotAction(state, a, botId)) actions.push(a)
		}
		return actions
	}

	if (!state.devCardPlayedThisTurn) {
		for (const card of ps.devCards) {
			if (!card.playable || card.playedThisTurn) continue
			if (card.type === "knight") {
				const a: GameAction = { type: "activate_knight", cardId: card.id }
				if (isLegalBotAction(state, a, botId)) actions.push(a)
			}
			if (card.type === "monopoly") {
				const a = pickMonopolyAction(state, botId, card.id)
				if (isLegalBotAction(state, a, botId)) actions.push(a)
			}
			if (card.type === "year_of_plenty") {
				const a = pickYearOfPlentyAction(state, botId, card.id)
				if (a && isLegalBotAction(state, a, botId)) actions.push(a)
			}
			if (card.type === "road_building") {
				const a = pickRoadBuildingAction(state, botId, card.id)
				if (a && isLegalBotAction(state, a, botId)) actions.push(a)
			}
		}
	}

	for (const intersectionId of listBuildableSettlementIntersections(state, botId, false)) {
		const a: GameAction = { type: "build_settlement", intersectionId }
		if (isLegalBotAction(state, a, botId)) actions.push(a)
	}

	for (const intersectionId of listUpgradeableCities(state, botId)) {
		const a: GameAction = { type: "build_city", intersectionId }
		if (isLegalBotAction(state, a, botId)) actions.push(a)
	}

	for (const edgeId of listBuildableRoadEdges(state, botId)) {
		const a: GameAction = { type: "build_road", edgeId }
		if (isLegalBotAction(state, a, botId)) actions.push(a)
	}

	if (hasResources(ps.hand, BUILD_COSTS.devCard) && state.devDeck.length > 0) {
		const a: GameAction = { type: "buy_dev_card" }
		if (isLegalBotAction(state, a, botId)) actions.push(a)
	}

	for (const a of enumerateBankTrades(state, botId)) {
		if (isLegalBotAction(state, a, botId)) actions.push(a)
	}

	if (view) {
		const offer = pickPlayerTradeOffer(state, botId)
		if (offer && isLegalBotAction(state, offer, botId)) actions.push(offer)
	}

	if (canAutoEndTurn(state)) {
		actions.push({ type: "end_turn" })
	}

	return actions
}

function enumerateBankTrades(state: GameState, playerId: string): GameAction[] {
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

export function enumerateDiscardAction(state: GameState, botId: string): GameAction | null {
	const cards = pickAutoDiscardCards(state, botId)
	if (!cards) return null
	return { type: "discard", cards }
}
