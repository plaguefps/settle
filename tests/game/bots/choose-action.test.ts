import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { pickNextBotAction } from "@/game/bots/choose-action"
import { applyAction } from "@/game/state/apply-action"
import { createInitialGameState } from "@/game/state/types"

const defaultSettings = { victoryPoints: 10, turnTimerSeconds: 0 }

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
})
