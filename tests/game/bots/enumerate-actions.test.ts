import type { GameState } from "@/game/state/types"
import { describe, expect, it } from "vitest"
import { enumerateYearOfPlentyActions } from "@/game/bots/dev-card-strategy"
import { enumeratePlayerTradeOffers } from "@/game/bots/trade-strategy"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { createInitialGameState } from "@/game/state/apply-action"
import { emptyHand } from "@/game/types"

const settings = roomSettingsSchema.parse({})

describe("enumerateYearOfPlentyActions", () => {
	it("lists bank-available resource pairs without simulating", () => {
		const state: GameState = {
			...createInitialGameState("r1", "Room", "host", "Host", settings),
			bankStock: { ...emptyHand(), lumber: 2, brick: 0, wool: 1, grain: 1, ore: 1 },
		}
		const actions = enumerateYearOfPlentyActions(state, "card-yop")
		expect(actions.length).toBeGreaterThan(0)
		expect(actions.every(a => a.type === "play_year_of_plenty" && a.cardId === "card-yop")).toBe(
			true,
		)
		expect(actions.some(a => a.type === "play_year_of_plenty" && a.resources[0] === "brick")).toBe(
			false,
		)
	})
})

describe("enumeratePlayerTradeOffers", () => {
	it("returns multiple favorable 1:1 offers for scoring", () => {
		const state: GameState = {
			...createInitialGameState("r1", "Room", "bot:1", "Bot", settings),
			phase: "playing",
			playerStates: [
				{
					userId: "bot:1",
					displayName: "Bot",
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
				{ userId: "bot:1", displayName: "Bot", isHost: true, ready: true, color: "#3498db" },
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			activeTradeOffers: [],
		}

		const offers = enumeratePlayerTradeOffers(state, "bot:1")
		expect(offers.length).toBeGreaterThan(1)
		expect(offers.every(a => a.type === "offer_trade")).toBe(true)
	})
})
