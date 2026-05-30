import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { pickNextBotAction } from "@/game/bots/choose-action"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { applyAction } from "@/game/state/apply-action"
import { createInitialGameStateForTest } from "@/game/state/types"
import { getCurrentPlayer } from "@/game/state/types"
import { canAutoEndTurn } from "@/game/turn-timer"

const settings = roomSettingsSchema.parse({})

describe("bot end turn", () => {
	it("ends turn when no worthwhile actions remain after rolling", () => {
		let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
		const withBot = applyAction(state, { type: "add_bot" }, "host")
		expect(Result.isOk(withBot)).toBe(true)
		if (Result.isError(withBot)) return
		state = {
			...withBot.value,
			players: withBot.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
		}
		const started = applyAction(state, { type: "start_game" }, "host")
		expect(Result.isOk(started)).toBe(true)
		if (Result.isError(started)) return

		// Fast-forward to playing with bot as current player (skip full setup in test).
		const bot = started.value.players.find(p => p.isBot)
		expect(bot).toBeDefined()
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

		const decision = pickNextBotAction(state)
		expect(decision?.action.type).toBe("end_turn")
	})
})
