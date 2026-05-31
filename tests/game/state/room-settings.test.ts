import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import {
	clampRoomSettingsPatch,
	clampTurnTimerSeconds,
	clampVictoryPoints,
	parseRoomSettings,
} from "@/game/state/room-settings"

describe("room settings clamp", () => {
	it("clamps victory points to lobby bounds", () => {
		expect(clampVictoryPoints(2)).toBe(3)
		expect(clampVictoryPoints(5)).toBe(5)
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

describe("parseRoomSettings", () => {
	it("accepts full settings objects", () => {
		const result = parseRoomSettings({ victoryPoints: 12, turnTimerSeconds: 45 })
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value).toEqual({ victoryPoints: 12, turnTimerSeconds: 45 })
	})

	it("merges partial updates onto base settings", () => {
		const result = parseRoomSettings(
			{ turnTimerSeconds: 90 },
			{ victoryPoints: 10, turnTimerSeconds: 60 },
		)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value.turnTimerSeconds).toBe(90)
		expect(result.value.victoryPoints).toBe(10)
	})

	it("rejects values outside schema bounds", () => {
		const result = parseRoomSettings({ victoryPoints: 2 })
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidSettingsError")
	})
})
