import { describe, expect, it } from "bun:test"
import {
	clampRoomSettingsPatch,
	clampTurnTimerSeconds,
	clampVictoryPoints,
} from "@/game/state/room-settings"

describe("room settings clamp", () => {
	it("clamps victory points to lobby bounds", () => {
		expect(clampVictoryPoints(5)).toBe(8)
		expect(clampVictoryPoints(20)).toBe(14)
		expect(clampVictoryPoints(Number.NaN, 11)).toBe(11)
	})

	it("clamps turn timer to lobby bounds", () => {
		expect(clampTurnTimerSeconds(0)).toBe(15)
		expect(clampTurnTimerSeconds(999)).toBe(120)
		expect(clampTurnTimerSeconds(Number.NaN, 45)).toBe(45)
	})

	it("returns a validated patch for the lobby UI", () => {
		const current = { victoryPoints: 10, turnTimerSeconds: 60 }
		expect(clampRoomSettingsPatch(current, { victoryPoints: 99 })).toEqual({
			victoryPoints: 14,
		})
		expect(clampRoomSettingsPatch(current, { turnTimerSeconds: 5 })).toEqual({
			turnTimerSeconds: 15,
		})
	})
})
