import { Result } from "better-result"
import { describe, expect, it } from "vitest"
import { generateBoard } from "@/game/board/generate"
import { intersectionsForHex } from "@/game/rules/validators"
import { applyAction, createInitialGameState } from "@/game/state/apply-action"
import { initPlayerStates } from "@/game/state/types"
import {
	autoTurnAction,
	DICE_ROLL_TIMER_MS,
	diceRollWeight,
	getTurnTimerDeadline,
	getTurnTimerKind,
	pickAutoRobberHex,
	scoreRobberHexImpact,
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

	it("weights dice numbers by roll probability", () => {
		expect(diceRollWeight(6)).toBe(5)
		expect(diceRollWeight(8)).toBe(5)
		expect(diceRollWeight(12)).toBe(1)
		expect(diceRollWeight(null)).toBe(0)
	})

	it("picks highest-impact hex by roll odds and opponent occupancy", () => {
		const boardResult = generateBoard("standard_spiral", 42)
		expect(Result.isOk(boardResult)).toBe(true)
		if (!Result.isOk(boardResult)) return
		const board = boardResult.value

		const hexByNumber = new Map<number, number>()
		for (let hexId = 0; hexId < board.hexes.length; hexId++) {
			const number = board.hexes[hexId]?.number
			if (number != null) hexByNumber.set(number, hexId)
		}
		const hex6 = hexByNumber.get(6)!
		const hex8 = hexByNumber.get(8)!
		const robberHex = hexByNumber.get(12)!

		const corner6 = intersectionsForHex(hex6)[0]!
		const corners8 = intersectionsForHex(hex8)
		const corner8a = corners8[0]!
		const corner8b = corners8[1]!

		const state = {
			...minimalPlayingState(),
			board: { ...board, robberHexId: robberHex },
			buildings: [
				{ intersectionId: corner6, playerId: "p2", kind: "settlement" as const },
				{ intersectionId: corner8a, playerId: "p2", kind: "settlement" as const },
				{ intersectionId: corner8b, playerId: "p2", kind: "city" as const },
			],
			pendingRobberMove: true,
			hasRolled: true,
		}

		expect(scoreRobberHexImpact(state, hex6, "p1")).toBe(5 * 1 * 1)
		expect(scoreRobberHexImpact(state, hex8, "p1")).toBe(5 * 1 * 3)
		expect(pickAutoRobberHex(state)).toBe(hex8)
	})

	it("falls back to any legal hex when no opponents are on the board", () => {
		const boardResult = generateBoard("standard_spiral", 42)
		expect(Result.isOk(boardResult)).toBe(true)
		if (!Result.isOk(boardResult)) return
		const board = boardResult.value
		const robberHex = board.robberHexId

		const state = {
			...minimalPlayingState(),
			board,
			buildings: [
				{
					intersectionId: intersectionsForHex(robberHex === 0 ? 1 : 0)[0]!,
					playerId: "p1",
					kind: "settlement" as const,
				},
			],
			pendingRobberMove: true,
			hasRolled: true,
		}

		const picked = pickAutoRobberHex(state)
		expect(picked).not.toBeNull()
		expect(picked).not.toBe(robberHex)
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
