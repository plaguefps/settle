import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { enumerateYearOfPlentyActions } from "@/shared/game/bots/dev-card-strategy"
import { enumeratePlayingTurnActions } from "@/shared/game/bots/enumerate-legal-actions"
import { enumeratePlayerTradeOffers } from "@/shared/game/bots/trade-strategy"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { emptyHand } from "@/shared/game/types"
import { runResult } from "../../../helpers/effect"
import { asDevCardId, asTradeOfferId, asUserId } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

describe("enumerateYearOfPlentyActions", () => {
	it("lists bank-available resource pairs without simulating", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "host", "Host", settings),
			bankStock: { ...emptyHand(), lumber: 2, brick: 0, wool: 1, grain: 1, ore: 1 },
		}
		const actions = enumerateYearOfPlentyActions(state, asDevCardId("card-yop"))
		expect(actions.length).toBeGreaterThan(0)
		expect(
			actions.every(a => a.type === "play_year_of_plenty" && a.cardId === asDevCardId("card-yop")),
		).toBe(true)
		expect(actions.some(a => a.type === "play_year_of_plenty" && a.resources[0] === "brick")).toBe(
			false,
		)
	})
})

describe("enumeratePlayingTurnActions", () => {
	it("excludes end_turn while an outgoing offer is open", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings),
			phase: "playing",
			playerStates: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 3, brick: 1, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: asUserId("human"),
					displayName: "Human",
					color: "#e74c3c",
					hand: emptyHand(),
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					isHost: true,
					ready: true,
					color: "#3498db",
				},
				{
					userId: asUserId("human"),
					displayName: "Human",
					isHost: false,
					ready: true,
					color: "#e74c3c",
				},
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			activeTradeOffers: [
				{
					id: asTradeOfferId("offer-1"),
					fromId: asUserId("bot:1"),
					toId: null,
					offer: { ...emptyHand(), lumber: 1 },
					request: { ...emptyHand(), brick: 1 },
					offerAny: false,
					requestAny: false,
					acceptorGiveByPlayerId: {},
					acceptedPlayerIds: [],
					createdAt: Date.now(),
					expiresAt: Date.now() + 10_000,
					declinedBy: [],
				},
			],
		}

		const actions = enumeratePlayingTurnActions(state, asUserId("bot:1"))
		expect(actions.some(a => a.type === "end_turn")).toBe(false)
		expect(actions.some(a => a.type === "offer_trade")).toBe(false)
		expect(actions.length).toBeGreaterThan(0)
	})

	it("offers move_robber instead of roll_dice after pre-roll knight", () => {
		const boardResult = runResult(generateBoard(42))
		expect(boardResult.ok).toBe(true)
		if (!boardResult.ok) return

		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings),
			phase: "playing",
			board: boardResult.value,
			playerStates: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand: emptyHand(),
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					isHost: true,
					ready: true,
					color: "#3498db",
				},
			],
			currentPlayerIndex: 0,
			hasRolled: false,
			pendingRobberMove: true,
			devCardPlayedThisTurn: true,
		}

		const actions = enumeratePlayingTurnActions(state, asUserId("bot:1"))
		expect(actions.some(a => a.type === "roll_dice")).toBe(false)
		expect(actions.some(a => a.type === "move_robber")).toBe(true)
	})
})

describe("enumeratePlayerTradeOffers", () => {
	it("returns no offers when no other player holds the requested resource", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings),
			phase: "playing",
			playerStates: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 3, brick: 0, wool: 1, grain: 1, ore: 0 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: asUserId("human"),
					displayName: "Human",
					color: "#e74c3c",
					hand: { ...emptyHand(), lumber: 0, brick: 0, wool: 2, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					isHost: true,
					ready: true,
					color: "#3498db",
				},
				{
					userId: asUserId("human"),
					displayName: "Human",
					isHost: false,
					ready: true,
					color: "#e74c3c",
				},
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			activeTradeOffers: [],
		}

		const offers = enumeratePlayerTradeOffers(state, asUserId("bot:1"))
		expect(offers.some(a => a.type === "offer_trade" && a.request.brick === 1)).toBe(false)
		expect(offers.some(a => a.type === "offer_trade" && a.request.ore === 1)).toBe(true)
	})

	it("does not re-offer the same terms after a declined offer this turn", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings),
			phase: "playing",
			playerStates: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 3, brick: 0, wool: 1, grain: 1, ore: 0 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: asUserId("human"),
					displayName: "Human",
					color: "#e74c3c",
					hand: { ...emptyHand(), lumber: 0, brick: 1, wool: 2, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					isHost: true,
					ready: true,
					color: "#3498db",
				},
				{
					userId: asUserId("human"),
					displayName: "Human",
					isHost: false,
					ready: true,
					color: "#e74c3c",
				},
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			activeTradeOffers: [],
			actionLog: [
				{ kind: "turn_separator" },
				{
					kind: "offered_trade",
					userId: asUserId("bot:1"),
					offer: { ...emptyHand(), lumber: 1 },
					request: { ...emptyHand(), ore: 1 },
					offerAny: false,
					requestAny: false,
				},
			],
		}

		const offers = enumeratePlayerTradeOffers(state, asUserId("bot:1"))
		expect(
			offers.some(a => a.type === "offer_trade" && a.offer.lumber === 1 && a.request.ore === 1),
		).toBe(false)
		expect(offers.some(a => a.type === "offer_trade")).toBe(true)
	})
})
