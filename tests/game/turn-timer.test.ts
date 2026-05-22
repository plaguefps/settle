import { Result } from "better-result"
import { describe, expect, it } from "vitest"
import { applyAction, createInitialGameState } from "@/game/state/apply-action"
import { initPlayerStates } from "@/game/state/types"
import {
	autoTurnAction,
	DICE_ROLL_TIMER_MS,
	getTurnTimerDeadline,
	getTurnTimerKind,
	pickAutoRobberHex,
	TURN_ACTION_TIMER_MS,
	withRollTimer,
} from "@/game/turn-timer"

function minimalPlayingState() {
	const base = createInitialGameState("r1", "Room", "p1", "Host", {
		boardMode: "standard_spiral",
		victoryPoints: 10,
		turnTimerSeconds: 0,
	})
	return {
		...base,
		phase: "playing" as const,
		playerStates: initPlayerStates({
			...base,
			players: [
				{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
				{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
			],
		}),
		currentPlayerIndex: 0,
		hasRolled: false,
	}
}

describe("turn timer helpers", () => {
	it("starts roll timer at turn begin", () => {
		const now = 1_000_000
		const state = withRollTimer(minimalPlayingState(), now)
		expect(state.turnRollDeadlineMs).toBe(now + DICE_ROLL_TIMER_MS)
		expect(state.turnActionDeadlineMs).toBeNull()
		expect(getTurnTimerKind(state)).toBe("roll")
		expect(getTurnTimerDeadline(state)).toBe(now + DICE_ROLL_TIMER_MS)
	})

	it("pauses deadline while discards are pending", () => {
		const state = {
			...minimalPlayingState(),
			hasRolled: true,
			turnActionDeadlineMs: Date.now() + TURN_ACTION_TIMER_MS,
			pendingDiscard: ["p2"],
		}
		expect(getTurnTimerDeadline(state)).toBeNull()
	})

	it("picks a robber hex different from the current one", () => {
		const state = {
			...minimalPlayingState(),
			board: {
				hexes: Array.from({ length: 19 }, () => ({ terrain: "hills" as const, number: 6 })),
				ports: [],
				robberHexId: 0,
			},
			pendingRobberMove: true,
			hasRolled: true,
		}
		expect(pickAutoRobberHex(state)).toBe(1)
	})

	it("auto action rolls when dice not rolled", () => {
		const state = withRollTimer(minimalPlayingState())
		expect(autoTurnAction(state)).toEqual({ type: "roll_dice" })
	})
})

describe("applyAction turn timers", () => {
	it("sets action deadline after roll_dice", () => {
		const state = withRollTimer(minimalPlayingState())
		const before = Date.now()
		const result = applyAction(state, { type: "roll_dice" }, "p1")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.turnRollDeadlineMs).toBeNull()
		expect(result.value.turnActionDeadlineMs).toBeGreaterThanOrEqual(before + TURN_ACTION_TIMER_MS)
		expect(result.value.hasRolled).toBe(true)
	})

	it("sets roll deadline for next player on end_turn", () => {
		let state = withRollTimer(minimalPlayingState())
		const roll = applyAction(state, { type: "roll_dice" }, "p1")
		expect(Result.isOk(roll)).toBe(true)
		if (!Result.isOk(roll)) return
		state = roll.value

		const before = Date.now()
		const ended = applyAction(state, { type: "end_turn" }, "p1")
		expect(Result.isOk(ended)).toBe(true)
		if (!Result.isOk(ended)) return
		expect(ended.value.currentPlayerIndex).toBe(1)
		expect(ended.value.turnRollDeadlineMs).toBeGreaterThanOrEqual(before + DICE_ROLL_TIMER_MS)
		expect(ended.value.turnActionDeadlineMs).toBeNull()
	})
})
