import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { getCurrentPlayer } from "@/shared/game/core/state-types"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"
import { applyBotDecision } from "./bot-turn-harness"

const settings = defaultRoomSettings()

function fourBotPlayingState() {
	let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
	for (let i = 0; i < 3; i++) {
		const added = runResult(applyAction(state, { type: "add_bot" }, uid("host")))
		expect(added.ok).toBe(true)
		if (!added.ok) throw added.error
		state = added.value
	}
	state = {
		...state,
		players: state.players.map(p => ({ ...p, ready: true })),
	}
	const started = runResult(applyAction(state, { type: "start_game" }, uid("host")))
	expect(started.ok).toBe(true)
	if (!started.ok) throw started.error
	return {
		...started.value,
		phase: "playing" as const,
		setupRound: null,
		hasRolled: false,
		pendingRobberMove: false,
	}
}

describe("bot playing loop", () => {
	it("each bot completes a full turn including the last player in order", () => {
		let state: GameState = fourBotPlayingState()

		const bots = state.players.filter(p => p.isBot)
		expect(bots.length).toBe(3)

		for (const bot of bots) {
			const idx = state.playerStates.findIndex(p => p.userId === bot.userId)
			state = { ...state, currentPlayerIndex: idx, hasRolled: false, pendingRobberMove: false }

			const startId = bot.userId
			const actionTypes: string[] = []
			for (let step = 0; step < 32; step++) {
				const stepResult = applyBotDecision(state)
				if (!stepResult.ok) break
				actionTypes.push(stepResult.decision.action.type)
				state = stepResult.state
				if (stepResult.decision.action.type === "end_turn") break
			}

			expect(actionTypes[0]).toBe("roll_dice")
			expect(actionTypes.at(-1)).toBe("end_turn")
			expect(getCurrentPlayer(state)?.userId).not.toBe(startId)
		}
	})
})
