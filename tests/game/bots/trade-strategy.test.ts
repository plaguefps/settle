import type { BotView } from "@/game/bots/bot-view"
import type { GameState } from "@/game/state/types"
import { describe, expect, it } from "vitest"
import { scoreTradeExchange } from "@/game/bots/heuristics"
import { pickMonopolyResource, pickTradeResponse } from "@/game/bots/trade-strategy"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { createInitialGameState } from "@/game/state/types"
import { emptyHand } from "@/game/types"

const settings = roomSettingsSchema.parse({})

describe("trade strategy", () => {
	it("picks monopoly resource the bot needs most from its own hand", () => {
		const view = {
			selfId: "bot:1",
			private: {
				hand: { ...emptyHand(), ore: 0, grain: 2, lumber: 1, brick: 1, wool: 1 },
				devCards: [],
			},
			public: { playerStates: [], settings, hostId: "host" },
		} as unknown as BotView
		expect(pickMonopolyResource(view)).toBe("ore")
	})

	it("scores receiving needed resources higher than giving surplus", () => {
		const hand = { ...emptyHand(), lumber: 4, brick: 0 }
		const score = scoreTradeExchange({ lumber: 1 }, { brick: 1 }, hand)
		expect(score).toBeGreaterThan(0)
	})

	it("accepts a favorable 1:1 trade from a human", () => {
		const state: GameState = {
			...createInitialGameState("r1", "Room", "human", "Human", settings),
			phase: "playing",
			playerStates: [
				{
					userId: "human",
					displayName: "Human",
					color: "#e74c3c",
					hand: emptyHand(),
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: "bot:1",
					displayName: "Bot 1",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 3, brick: 0, wool: 1, grain: 1, ore: 0 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{ userId: "human", displayName: "Human", isHost: true, ready: true, color: "#e74c3c" },
				{
					userId: "bot:1",
					displayName: "Bot 1",
					isHost: false,
					ready: true,
					color: "#3498db",
					isBot: true,
				},
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			activeTradeOffers: [
				{
					id: "offer-1",
					fromId: "human",
					toId: null,
					offer: { brick: 1 },
					request: { lumber: 1 },
					offerAny: false,
					requestAny: false,
					acceptorGiveByPlayerId: {},
					createdAt: Date.now(),
					expiresAt: Date.now() + 10_000,
					declinedBy: [],
					acceptorGiveByPlayerId: {},
				},
			],
		}

		const response = pickTradeResponse(state, "bot:1", state.activeTradeOffers[0]!)
		expect(response?.type).toBe("accept_trade")
	})
})
