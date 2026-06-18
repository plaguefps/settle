import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect, it } from "bun:test"
import { pickNextBotAction } from "@/shared/game/bots/choose-action"
import { clearStuckRoadBuilding } from "@/shared/game/bots/playing-blockers"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { canAutoEndTurn } from "@/shared/game/turn-timer"
import { runOk } from "../../../helpers/effect"
import { asUserId } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

describe("playing blockers", () => {
	it("does not pick roll_dice while any player must discard", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings),
			phase: "playing",
			players: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					isHost: true,
					ready: true,
					color: "#3498db",
					isBot: true,
				},
				{
					userId: asUserId("human"),
					displayName: "Human",
					isHost: false,
					ready: true,
					color: "#e74c3c",
				},
			],
			playerStates: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 1 },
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
					hand: { lumber: 4, brick: 4, wool: 4, grain: 4, ore: 4 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 15, settlements: 5, cities: 4 },
				},
			],
			currentPlayerIndex: 0,
			hasRolled: false,
			pendingRobberMove: false,
			pendingDiscard: [asUserId("human")],
		}

		expect(runOk(pickNextBotAction(state))).toBeNull()
	})

	it("clears road building with no placements so the bot can end turn", () => {
		const state: GameState = {
			...createInitialGameStateForTest("r1", "Room", "bot:1", "Bot", settings),
			phase: "playing",
			players: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					isHost: true,
					ready: true,
					color: "#3498db",
					isBot: true,
				},
			],
			playerStates: [
				{
					userId: asUserId("bot:1"),
					displayName: "Bot",
					color: "#3498db",
					hand: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 },
					devCards: [],
					knightsPlayed: 0,
					freeRoads: 0,
					victoryPointCards: 0,
					productionStock: { roads: 0, settlements: 5, cities: 4 },
				},
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			pendingRobberMove: false,
			roadBuildingPending: { userId: asUserId("bot:1"), buildsRemaining: 1 },
			roads: [],
			buildings: [],
		}

		expect(clearStuckRoadBuilding(state).roadBuildingPending).toBeNull()
		expect(canAutoEndTurn(clearStuckRoadBuilding(state))).toBe(true)
		expect(runOk(pickNextBotAction(state))?.action.type).toBe("end_turn")
	})
})
