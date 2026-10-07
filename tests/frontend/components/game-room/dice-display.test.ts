import { describe, expect } from "bun:test"
import { diceVisualState, idleDiceForRoom } from "@/frontend/components/game-room/dice-display"
import { it } from "../../../alchemy-test"

describe("idleDiceForRoom", () => {
	it("returns 1,1 or 6,6 deterministically per room", () => {
		const a = idleDiceForRoom("room-a")
		const b = idleDiceForRoom("room-a")
		const c = idleDiceForRoom("room-b")

		expect(a).toEqual(b)
		for (const dice of [a, c]) {
			expect(dice[0]).toBe(dice[1])
			expect([1, 6]).toContain(dice[0])
		}
	})
})

describe("diceVisualState", () => {
	it("bobs only before the first roll when the player can roll", () => {
		expect(diceVisualState({ canRoll: true, bobbing: true, isBeforeFirstRoll: true })).toEqual({
			bobbingActive: true,
			muted: false,
		})
		expect(diceVisualState({ canRoll: true, bobbing: true, isBeforeFirstRoll: false })).toEqual({
			bobbingActive: false,
			muted: false,
		})
	})

	it("mutes dice unless the viewer can roll", () => {
		expect(diceVisualState({ canRoll: false, bobbing: false, isBeforeFirstRoll: false })).toEqual({
			bobbingActive: false,
			muted: true,
		})
		expect(diceVisualState({ canRoll: true, bobbing: false, isBeforeFirstRoll: false })).toEqual({
			bobbingActive: false,
			muted: false,
		})
	})
})
