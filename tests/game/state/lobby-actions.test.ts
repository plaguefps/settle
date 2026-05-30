import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { handleKick, handleUpdateSettings, isLobbyBanned } from "@/game/state/lobby-actions"
import { createInitialGameStateForTest } from "@/game/state/types"
import { MIN_TURN_TIMER_SECONDS } from "@/game/types"

function lobbyWithGuest() {
	const base = createInitialGameStateForTest(
		"room-1",
		"Test Room",
		"host",
		"Host",
		roomSettingsSchema.parse({}),
	)
	return {
		...base,
		players: [
			...base.players,
			{ userId: "p2", displayName: "Player 2", isHost: false, ready: false, color: "#3498db" },
		],
		disconnectedUserIds: ["p2"],
	}
}

describe("isLobbyBanned", () => {
	it("is false for users not in bannedUserIds", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			roomSettingsSchema.parse({}),
		)
		expect(isLobbyBanned(state, "stranger")).toBe(false)
	})

	it("is true when userId is listed in bannedUserIds", () => {
		const state = { ...lobbyWithGuest(), bannedUserIds: ["p2"] }
		expect(isLobbyBanned(state, "p2")).toBe(true)
	})
})

describe("handleUpdateSettings", () => {
	it("rejects invalid turn timer values", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			roomSettingsSchema.parse({}),
		)
		const result = handleUpdateSettings(state, "host", {
			turnTimerSeconds: MIN_TURN_TIMER_SECONDS - 1,
		})
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidSettingsError")
	})

	it("applies valid setting changes", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			roomSettingsSchema.parse({}),
		)
		const result = handleUpdateSettings(state, "host", { turnTimerSeconds: 90 })
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value.settings.turnTimerSeconds).toBe(90)
	})
})

describe("handleKick", () => {
	it("rejects kicks after the game has left lobby", () => {
		const lobby = lobbyWithGuest()
		const started = { ...lobby, phase: "setup" as const }
		const result = handleKick(started, "host", "p2")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidActionError")
	})

	it("removes disconnected guests and records a single ban entry", () => {
		const result = handleKick(lobbyWithGuest(), "host", "p2")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value.players.map(p => p.userId)).toEqual(["host"])
		expect(result.value.disconnectedUserIds).toEqual([])
		expect(result.value.bannedUserIds).toEqual(["p2"])
	})

	it("does not duplicate bannedUserIds when the target is already banned", () => {
		const alreadyBanned = { ...lobbyWithGuest(), bannedUserIds: ["p2"] }
		const result = handleKick(alreadyBanned, "host", "p2")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value.bannedUserIds).toEqual(["p2"])
	})
})
