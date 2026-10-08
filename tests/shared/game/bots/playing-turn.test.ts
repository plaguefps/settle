import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import { pickNextBotAction } from "@/shared/game/bots/choose-action"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { getCurrentPlayer } from "@/shared/game/core/state-types"
import { it } from "../../../alchemy-test"
import { runOk, runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

function botPlayingState(): GameState {
	let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
	const withBot = runResult(applyAction(state, { type: "add_bot" }, uid("host")))
	expect(withBot.ok).toBe(true)
	if (!withBot.ok) throw withBot.error
	state = {
		...withBot.value,
		players: withBot.value.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
	}
	const started = runResult(applyAction(state, { type: "start_game" }, uid("host")))
	expect(started.ok).toBe(true)
	if (!started.ok) throw started.error

	const bot = started.value.players.find(p => p.isBot)
	expect([bot?.isBot, bot?.displayName, bot?.ready]).toEqual([true, "Bot 1", false])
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
			const decision = runOk(pickNextBotAction(state))
			if (!decision) break
			expect(decision.playerId).toBe(botId)
			actionTypes.push(decision.action.type)

			const result = runResult(applyAction(state, decision.action, decision.playerId))
			expect(result.ok).toBe(true)
			if (!result.ok) break
			state = result.value

			if (decision.action.type === "end_turn") break
		}

		expect(actionTypes[0]).toBe("roll_dice")
		expect(actionTypes.at(-1)).toBe("end_turn")
	})
})
