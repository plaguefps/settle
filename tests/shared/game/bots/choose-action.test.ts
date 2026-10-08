import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import { pickNextBotAction } from "@/shared/game/bots/choose-action"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { emptyHand } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { runOk, runResult } from "../../../helpers/effect"
import { offer, uid } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

describe("pickNextBotAction", () => {
	it("returns setup settlement for bot on setup turn", () => {
		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
		const withBot = runResult(applyAction(state, { type: "add_bot" }, uid("host")))
		expect(withBot.ok).toBe(true)
		if (!withBot.ok) return
		state = withBot.value

		state = {
			...state,
			players: state.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = runResult(applyAction(state, { type: "start_game" }, uid("host")))
		expect(started.ok).toBe(true)
		if (!started.ok) return
		state = started.value

		const bot = state.players.find(p => p.isBot)
		expect([bot?.isBot, bot?.displayName, bot?.ready]).toEqual([true, "Bot 1", false])

		const order = state.setupTurnOrder
		const firstIdx = order[0] ?? 0
		const firstPlayer = state.playerStates[firstIdx]?.userId
		if (firstPlayer !== bot!.userId) {
			return
		}

		const decision = runOk(pickNextBotAction(state))
		expect(decision).not.toBeNull()
		expect(decision!.playerId).toBe(bot!.userId)
		expect(decision!.action.type).toBe("setup_build_settlement")
	})

	it("prioritizes confirm_trade when the bot must finalize an accepted offer", () => {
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

		const decision = runOk(pickNextBotAction(state))
		expect(decision).toEqual({
			playerId: uid("bot:1"),
			action: {
				type: "confirm_trade",
				offerId: offer("offer-1"),
				withPlayerId: uid("human"),
			},
		})
	})
})
