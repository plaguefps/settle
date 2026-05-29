import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { pickNextBotAction } from "@/game/bots/choose-action"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { applyAction } from "@/game/state/apply-action"
import { createInitialGameState, type GameState } from "@/game/state/types"
import { emptyHand } from "@/game/types"

const defaultSettings = { victoryPoints: 10, turnTimerSeconds: 0 }
const settings = roomSettingsSchema.parse({})

describe("pickNextBotAction", () => {
	it("returns setup settlement for bot on setup turn", () => {
		let state = createInitialGameState("r1", "Room", "host", "Host", defaultSettings)
		const withBot = applyAction(state, { type: "add_bot" }, "host")
		expect(Result.isOk(withBot)).toBe(true)
		if (Result.isError(withBot)) return
		state = withBot.value

		state = {
			...state,
			players: state.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = applyAction(state, { type: "start_game" }, "host")
		expect(Result.isOk(started)).toBe(true)
		if (Result.isError(started)) return
		state = started.value

		const bot = state.players.find(p => p.isBot)
		expect(bot).toBeDefined()

		const order = state.setupTurnOrder
		const firstIdx = order[0] ?? 0
		const firstPlayer = state.playerStates[firstIdx]?.userId
		if (firstPlayer !== bot!.userId) {
			return
		}

		const decision = pickNextBotAction(state)
		expect(decision).not.toBeNull()
		expect(decision!.playerId).toBe(bot!.userId)
		expect(decision!.action.type).toBe("setup_build_settlement")
	})

	it("prioritizes confirm_trade when the bot must finalize an accepted offer", () => {
		const state: GameState = {
			...createInitialGameState("r1", "Room", "bot:1", "Bot 1", settings),
			phase: "playing",
			playerStates: [
				{
					userId: "bot:1",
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
					userId: "human",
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
					userId: "bot:1",
					displayName: "Bot 1",
					isHost: true,
					ready: true,
					color: "#3498db",
					isBot: true,
				},
				{ userId: "human", displayName: "Human", isHost: false, ready: true, color: "#e74c3c" },
			],
			currentPlayerIndex: 0,
			hasRolled: true,
			activeTradeOffers: [
				{
					id: "offer-1",
					fromId: "bot:1",
					toId: null,
					offer: { lumber: 1 },
					request: { brick: 1 },
					offerAny: false,
					requestAny: false,
					acceptorGiveByPlayerId: { human: { brick: 1 } },
					acceptedPlayerIds: ["human"],
					createdAt: Date.now(),
					expiresAt: Date.now() + 10_000,
					declinedBy: [],
				},
			],
		}

		const decision = pickNextBotAction(state)
		expect(decision).toEqual({
			playerId: "bot:1",
			action: { type: "confirm_trade", offerId: "offer-1", withPlayerId: "human" },
		})
	})
})
