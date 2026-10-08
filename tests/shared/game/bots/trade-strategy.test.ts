import type { BotView } from "@/shared/game/bots/bot-view"
import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import {
	botProducesResource,
	botShouldSeekResource,
	resourcesAtIntersection,
	scoreTradeExchange,
} from "@/shared/game/bots/heuristics"
import { enumeratePlayerTradeOffers } from "@/shared/game/bots/trade-strategy"
import {
	pickMonopolyResource,
	pickTradeConfirmation,
	pickTradeResponse,
} from "@/shared/game/bots/trade-strategy"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { emptyHand } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { runOk, runResult } from "../../../helpers/effect"
import { offer, uid } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

describe("trade strategy", () => {
	it("picks monopoly resource the bot needs most from its own hand", () => {
		const view = {
			selfId: uid("bot:1"),
			private: {
				hand: { ...emptyHand(), ore: 0, grain: 2, lumber: 1, brick: 1, wool: 1 },
				devCards: [],
			},
			public: { playerStates: [], settings, hostId: uid("host") },
		} as unknown as BotView
		expect(pickMonopolyResource(view)).toBe("ore")
	})

	it("does not seek a produced resource unless one card unlocks a build", () => {
		const board = runResult(generateBoard(42))
		expect(board.ok).toBe(true)
		if (!board.ok) return

		const base = createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings)
		let woolIntersection = -1
		for (let i = 0; i < 54; i++) {
			const resources = resourcesAtIntersection({ ...base, board: board.value, buildings: [] }, i)
			if (resources.includes("wool")) {
				woolIntersection = i
				break
			}
		}
		expect(woolIntersection).toBeGreaterThanOrEqual(0)

		const hand = { ...emptyHand(), lumber: 3, brick: 0, wool: 0, grain: 1, ore: 1 }
		const state: GameState = {
			...base,
			phase: "playing",
			board: board.value,
			buildings: [{ intersectionId: woolIntersection, playerId: uid("bot:1"), kind: "settlement" }],
			playerStates: [
				{
					userId: uid("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand,
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
		}

		expect(botProducesResource(state, uid("bot:1"), "wool")).toBe(true)
		expect(botShouldSeekResource(state, uid("bot:1"), "wool", hand)).toBe(false)
		expect(botShouldSeekResource(state, uid("bot:1"), "brick", hand)).toBe(true)
	})

	it("omits trade offers for produced resources without a build unlock", () => {
		const board = runResult(generateBoard(42))
		expect(board.ok).toBe(true)
		if (!board.ok) return

		const base = createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings)
		let woolIntersection = -1
		for (let i = 0; i < 54; i++) {
			const resources = resourcesAtIntersection({ ...base, board: board.value, buildings: [] }, i)
			if (resources.includes("wool")) {
				woolIntersection = i
				break
			}
		}
		expect(woolIntersection).toBeGreaterThanOrEqual(0)

		const state: GameState = {
			...base,
			phase: "playing",
			board: board.value,
			buildings: [{ intersectionId: woolIntersection, playerId: uid("bot:1"), kind: "settlement" }],
			playerStates: [
				{
					userId: uid("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 3, brick: 0, wool: 0, grain: 1, ore: 0 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: uid("human"),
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
					userId: uid("bot:1"),
					displayName: "Bot",
					isHost: true,
					ready: true,
					color: "#3498db",
				},
				{
					userId: uid("human"),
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

		const offers = enumeratePlayerTradeOffers(state, uid("bot:1"))
		expect(offers.some(a => a.type === "offer_trade" && a.request.wool === 1)).toBe(false)
		expect(offers.some(a => a.type === "offer_trade" && a.request.brick === 1)).toBe(true)
	})

	it("scores receiving needed resources higher than giving surplus", () => {
		const hand = { ...emptyHand(), lumber: 4, brick: 0 }
		expect(scoreTradeExchange({ lumber: 1 }, { brick: 1 }, hand)).toBe(1.4)
	})

	it("accepts a favorable 1:1 trade from a human", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "human", "Human", settings),
			phase: "playing",
			playerStates: [
				{
					userId: uid("human"),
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
					userId: uid("bot:1"),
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
				{
					userId: uid("human"),
					displayName: "Human",
					isHost: true,
					ready: true,
					color: "#e74c3c",
				},
				{
					userId: uid("bot:1"),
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
					id: offer("offer-1"),
					fromId: uid("human"),
					toId: null,
					offer: { brick: 1 },
					request: { lumber: 1 },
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

		const response = runOk(pickTradeResponse(state, uid("bot:1"), state.activeTradeOffers[0]!))
		expect(response?.type).toBe("accept_trade")
	})

	it("confirms an open offer after a human accepts", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot 1", settings),
			phase: "playing",
			playerStates: [
				{
					userId: uid("bot:1"),
					displayName: "Bot 1",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 2, brick: 0, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: uid("human"),
					displayName: "Human",
					color: "#e74c3c",
					hand: { ...emptyHand(), lumber: 0, brick: 2, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{
					userId: uid("bot:1"),
					displayName: "Bot 1",
					isHost: true,
					ready: true,
					color: "#3498db",
					isBot: true,
				},
				{
					userId: uid("human"),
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
					id: offer("offer-1"),
					fromId: uid("bot:1"),
					toId: null,
					offer: { lumber: 1 },
					request: { brick: 1 },
					offerAny: false,
					requestAny: false,
					acceptorGiveByPlayerId: { [uid("human")]: { brick: 1 } },
					acceptedPlayerIds: [uid("human")],
					createdAt: Date.now(),
					expiresAt: Date.now() + 10_000,
					declinedBy: [],
				},
			],
		}

		const confirm = runOk(pickTradeConfirmation(state, uid("bot:1")))
		expect(confirm).toEqual({
			type: "confirm_trade",
			offerId: offer("offer-1"),
			withPlayerId: uid("human"),
		})
	})

	it("confirms the first acceptor (first-come-first-served)", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot 1", settings),
			phase: "playing",
			playerStates: [
				{
					userId: uid("bot:1"),
					displayName: "Bot 1",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 2, brick: 0, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: uid("human"),
					displayName: "Human",
					color: "#e74c3c",
					hand: { ...emptyHand(), lumber: 0, brick: 2, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: uid("bot:2"),
					displayName: "Bot 2",
					color: "#2ecc71",
					hand: { ...emptyHand(), lumber: 0, brick: 3, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{
					userId: uid("bot:1"),
					displayName: "Bot 1",
					isHost: true,
					ready: true,
					color: "#3498db",
					isBot: true,
				},
				{
					userId: uid("human"),
					displayName: "Human",
					isHost: false,
					ready: true,
					color: "#e74c3c",
				},
				{
					userId: uid("bot:2"),
					displayName: "Bot 2",
					isHost: false,
					ready: true,
					color: "#2ecc71",
					isBot: true,
				},
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			activeTradeOffers: [
				{
					id: offer("offer-1"),
					fromId: uid("bot:1"),
					toId: null,
					offer: { lumber: 1 },
					request: { brick: 1 },
					offerAny: false,
					requestAny: false,
					acceptorGiveByPlayerId: {
						[uid("bot:2")]: { brick: 1 },
						[uid("human")]: { brick: 1 },
					},
					acceptedPlayerIds: [uid("human"), uid("bot:2")],
					createdAt: Date.now(),
					expiresAt: Date.now() + 10_000,
					declinedBy: [],
				},
			],
		}

		const confirm = runOk(pickTradeConfirmation(state, uid("bot:1")))
		expect(confirm?.type).toBe("confirm_trade")
		if (confirm?.type === "confirm_trade") {
			expect(confirm.withPlayerId).toBe(uid("human"))
		}
	})

	it("rejects unfavorable trades", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "human", "Human", settings),
			phase: "playing",
			playerStates: [
				{
					userId: uid("human"),
					displayName: "Human",
					color: "#e74c3c",
					hand: { ...emptyHand(), lumber: 1, brick: 0, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
				{
					userId: uid("bot:1"),
					displayName: "Bot 1",
					color: "#3498db",
					hand: { ...emptyHand(), lumber: 0, brick: 3, wool: 1, grain: 1, ore: 1 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			players: [
				{
					userId: uid("human"),
					displayName: "Human",
					isHost: true,
					ready: true,
					color: "#e74c3c",
				},
				{
					userId: uid("bot:1"),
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
					id: offer("offer-1"),
					fromId: uid("human"),
					toId: null,
					offer: { lumber: 1 },
					request: { ore: 2 },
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

		expect(runOk(pickTradeResponse(state, uid("bot:1"), state.activeTradeOffers[0]!))).toEqual({
			type: "reject_trade",
			offerId: offer("offer-1"),
		})
	})
})
