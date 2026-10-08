import { describe, expect } from "bun:test"
import { pickNextBotAction } from "@/shared/game/bots/choose-action"
import { canBotAutoEndTurn } from "@/shared/game/bots/playing-blockers"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { getCurrentPlayer } from "@/shared/game/core/state-types"
import { canAutoEndTurn } from "@/shared/game/turn-timer"
import { it } from "../../../alchemy-test"
import { runOk, runResult } from "../../../helpers/effect"
import { offer, uid } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

describe("bot end turn", () => {
	it("ends turn when no worthwhile actions remain after rolling", () => {
		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
		const withBot = runResult(applyAction(state, { type: "add_bot" }, uid("host")))
		expect(withBot.ok).toBe(true)
		if (!withBot.ok) return
		state = {
			...withBot.value,
			players: withBot.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = runResult(applyAction(state, { type: "start_game" }, uid("host")))
		expect(started.ok).toBe(true)
		if (!started.ok) return

		// Fast-forward to playing with bot as current player (skip full setup in test).
		const bot = started.value.players.find(p => p.isBot)
		expect([bot?.isBot, bot?.displayName, bot?.ready]).toEqual([true, "Bot 1", false])
		if (!bot) return

		state = {
			...started.value,
			phase: "playing",
			setupRound: null,
			hasRolled: true,
			pendingRobberMove: false,
			currentPlayerIndex: started.value.playerStates.findIndex(p => p.userId === bot.userId),
		}
		expect(getCurrentPlayer(state)?.userId).toBe(bot.userId)
		expect(canAutoEndTurn(state)).toBe(true)

		const decision = runOk(pickNextBotAction(state))
		expect(decision?.action.type).toBe("end_turn")
	})

	it("does not end turn while an outgoing trade is open", () => {
		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
		const withBot = runResult(applyAction(state, { type: "add_bot" }, uid("host")))
		expect(withBot.ok).toBe(true)
		if (!withBot.ok) return
		state = {
			...withBot.value,
			players: withBot.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = runResult(applyAction(state, { type: "start_game" }, uid("host")))
		expect(started.ok).toBe(true)
		if (!started.ok) return

		const bot = started.value.players.find(p => p.isBot)
		expect([bot?.isBot, bot?.displayName, bot?.ready]).toEqual([true, "Bot 1", false])
		if (!bot) return

		state = {
			...started.value,
			phase: "playing",
			setupRound: null,
			hasRolled: true,
			pendingRobberMove: false,
			currentPlayerIndex: started.value.playerStates.findIndex(p => p.userId === bot.userId),
			activeTradeOffers: [
				{
					id: offer("offer-1"),
					fromId: bot.userId,
					toId: null,
					offer: { lumber: 1 },
					request: { brick: 1 },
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

		expect(canAutoEndTurn(state)).toBe(true)
		expect(canBotAutoEndTurn(state, bot.userId)).toBe(false)
		const decision = runOk(pickNextBotAction(state))
		expect(decision).toBeNull()
	})
})
