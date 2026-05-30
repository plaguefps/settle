import type { GameState } from "@/game/state/types"
import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { pickNextBotAction } from "@/game/bots/choose-action"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { applyAction } from "@/game/state/apply-action"
import { createInitialGameStateForTest } from "@/game/state/types"
import { getCurrentPlayer } from "@/game/state/types"

const settings = roomSettingsSchema.parse({})

function botPlayingState(): GameState {
	let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
	const withBot = applyAction(state, { type: "add_bot" }, "host")
	expect(Result.isOk(withBot)).toBe(true)
	if (Result.isError(withBot)) throw withBot.error
	state = {
		...withBot.value,
		players: withBot.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
	}
	const started = applyAction(state, { type: "start_game" }, "host")
	expect(Result.isOk(started)).toBe(true)
	if (Result.isError(started)) throw started.error

	const bot = started.value.players.find(p => p.isBot)
	expect(bot).toBeDefined()
	if (!bot) throw new Error("missing bot")

	const playing: GameState = {
		...started.value,
		phase: "playing",
		setupRound: null,
		hasRolled: false,
		pendingRobberMove: false,
		currentPlayerIndex: started.value.playerStates.findIndex(p => p.userId === bot.userId),
	}
	return playing
}

describe("bot playing turn", () => {
	it("rolls dice then ends turn when no productive moves remain", () => {
		let state = botPlayingState()
		const botId = getCurrentPlayer(state)!.userId
		const actionTypes: string[] = []

		for (let step = 0; step < 24; step++) {
			const decision = pickNextBotAction(state)
			if (!decision) break
			expect(decision.playerId).toBe(botId)
			actionTypes.push(decision.action.type)

			const result = applyAction(state, decision.action, decision.playerId)
			expect(Result.isOk(result)).toBe(true)
			if (Result.isError(result)) break
			state = result.value

			if (decision.action.type === "end_turn") break
		}

		expect(actionTypes[0]).toBe("roll_dice")
		expect(actionTypes.at(-1)).toBe("end_turn")
	})
})
