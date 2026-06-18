import type { GameState } from "@/shared/game/protocol/state/game"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { describe, expect, it } from "bun:test"
import { computeGameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import { toPublicState } from "@/shared/game/core/state-types"
import { asPlayerId, asRoomId, asUserId } from "../../../helpers/test-ids"

function finishedState(): GameState {
	return {
		phase: "finished",
		roomId: asRoomId("room-1"),
		name: "Test",
		hostId: asUserId("p1"),
		isPublic: false,
		settings: { victoryPoints: 10, turnTimerSeconds: 60 },
		players: [
			{
				userId: asUserId("p1"),
				displayName: "Alice",
				isHost: true,
				ready: false,
				color: "#e74c3c",
			},
			{ userId: asUserId("p2"), displayName: "Bob", isHost: false, ready: false, color: "#3498db" },
		],
		playerStates: [
			{
				userId: asUserId("p1"),
				displayName: "Alice",
				color: "#e74c3c",
				hand: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 },
				devCards: [],
				knightsPlayed: 2,
				freeRoads: 0,
				victoryPointCards: 1,
				productionStock: { roads: 12, settlements: 3, cities: 4 },
			},
			{
				userId: asUserId("p2"),
				displayName: "Bob",
				color: "#3498db",
				hand: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 },
				devCards: [],
				knightsPlayed: 0,
				freeRoads: 0,
				victoryPointCards: 0,
				productionStock: { roads: 14, settlements: 4, cities: 4 },
			},
		],
		board: null,
		roads: [
			{ edgeId: 0, playerId: asPlayerId("p1") },
			{ edgeId: 1, playerId: asPlayerId("p1") },
		],
		buildings: [
			{ intersectionId: 0, playerId: asPlayerId("p1"), kind: "settlement" },
			{ intersectionId: 1, playerId: asPlayerId("p2"), kind: "city" },
		],
		currentPlayerIndex: 0,
		setupRound: null,
		setupStep: 0,
		setupTurnOrder: [],
		setupPendingIntersection: null,
		lastDice: [3, 4],
		hasRolled: false,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
		longestRoadPlayerId: null,
		largestArmyPlayerId: null,
		winnerId: asUserId("p1"),
		pendingDiscard: [],
		pendingRobberMove: false,
		roadBuildingPending: null,
		activeTradeOffers: [],
		bankStock: { lumber: 19, brick: 19, wool: 19, grain: 19, ore: 19 },
		devDeck: [],
		seed: 1,
		actionLog: [
			{ kind: "rolled", userId: asUserId("p1"), dice: [3, 4] },
			{ kind: "rolled", userId: asUserId("p2"), dice: [2, 2] },
			{
				kind: "got_resources",
				userId: asUserId("p1"),
				resources: { lumber: 2, brick: 1 },
				source: "dice",
			},
			{
				kind: "got_resources",
				userId: asUserId("p1"),
				resources: { wool: 2 },
				source: "year_of_plenty",
			},
			{
				kind: "bank_traded",
				userId: asUserId("p2"),
				gave: { ore: 4 },
				took: { grain: 1 },
			},
			{
				kind: "accepted_trade",
				fromUserId: asUserId("p1"),
				toUserId: asUserId("p2"),
				gave: { lumber: 1 },
				took: { wool: 1 },
				offerAny: false,
				requestAny: false,
			},
			{
				kind: "stole",
				source: "monopoly",
				thiefId: asUserId("p1"),
				victimId: asUserId("p2"),
				resource: "grain",
				amount: 3,
			},
		] satisfies GameLogEntry[],
		disconnectedUserIds: [],
		bannedUserIds: [],
		turnRollDeadlineMs: null,
		turnActionDeadlineMs: null,
		turnDiscardDeadlineMs: null,
		turnActionFrozenRemainingMs: null,
	}
}

describe("computeGameAnalytics", () => {
	it("aggregates overview, dice, production, and source buckets", () => {
		const state = finishedState()
		const publicState = toPublicState(state)
		const analytics = computeGameAnalytics({
			publicState,
			actionLog: state.actionLog,
			viewerUserId: asUserId("p1"),
		})

		expect(analytics.overview).toEqual([
			expect.objectContaining({
				displayName: "Alice",
				roadsBuilt: 2,
				settlementsBuilt: 1,
				citiesBuilt: 0,
				victoryPointCards: 1,
				knightsPlayed: 2,
			}),
			expect.objectContaining({
				displayName: "Bob",
				roadsBuilt: 0,
				settlementsBuilt: 0,
				citiesBuilt: 1,
				victoryPointCards: 0,
			}),
		])

		expect(analytics.diceRolls.find(d => d.total === 7)?.count).toBe(1)
		expect(analytics.diceRolls.find(d => d.total === 4)?.count).toBe(1)

		expect(analytics.resourcesProduced.find(r => r.resource === "lumber")?.count).toBe(2)
		expect(analytics.resourcesProduced.find(r => r.resource === "wool")?.count).toBe(2)

		const aliceSources = analytics.resourceSources.find(r => r.userId === "p1")
		expect(aliceSources?.produced).toBe(5)
		expect(aliceSources?.trading).toBe(1)
		expect(aliceSources?.stolen).toBe(3)
		expect(aliceSources?.topSource).toBe("produced")

		const bobSources = analytics.resourceSources.find(r => r.userId === "p2")
		expect(bobSources?.trading).toBe(2)
	})

	it("hides opponent VP dev cards mid-game", () => {
		const state = finishedState()
		state.phase = "playing"
		state.winnerId = null
		const publicState = toPublicState(state)
		const analytics = computeGameAnalytics({
			publicState,
			actionLog: state.actionLog,
			viewerUserId: asUserId("p2"),
			viewerTotalVictoryPoints: 2,
		})

		expect(analytics.overview.find(p => p.userId === "p1")?.victoryPointCards).toBeNull()
		expect(analytics.overview.find(p => p.userId === "p2")?.victoryPointCards).toBe(0)
	})
})
