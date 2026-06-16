import { describe, expect, it } from "bun:test"
import {
	handleKick,
	handleLobbyLeave,
	handleUpdateSettings,
	isLobbyBanned,
} from "@/shared/game/core/lobby-actions"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { MIN_TURN_TIMER_SECONDS } from "@/shared/game/types"
import { runResult } from "../../../helpers/effect"

function lobbyWithGuest() {
	const base = createInitialGameStateForTest(
		"room-1",
		"Test Room",
		"host",
		"Host",
		defaultRoomSettings(),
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
			defaultRoomSettings(),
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
			defaultRoomSettings(),
		)
		const result = runResult(
			handleUpdateSettings(state, "host", {
				turnTimerSeconds: MIN_TURN_TIMER_SECONDS - 1,
			}),
		)
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidSettingsError")
	})

	it("applies valid setting changes", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const result = runResult(handleUpdateSettings(state, "host", { turnTimerSeconds: 90 }))
		expect(result.ok).toBe(true)
		if (!result.ok) throw new Error("expected ok")
		expect(result.value.settings.turnTimerSeconds).toBe(90)
	})
})

describe("handleLobbyLeave", () => {
	it("removes a guest and clears disconnected status", () => {
		const next = handleLobbyLeave(lobbyWithGuest(), "p2")
		expect(next?.players.map(p => p.userId)).toEqual(["host"])
		expect(next?.disconnectedUserIds).toEqual([])
	})

	it("transfers host to the next seated player", () => {
		const lobby = lobbyWithGuest()
		const next = handleLobbyLeave(lobby, "host")
		expect(next?.hostId).toBe("p2")
		expect(next?.players).toEqual([
			{ userId: "p2", displayName: "Player 2", isHost: true, ready: false, color: "#3498db" },
		])
	})

	it("returns null when the user is not seated", () => {
		expect(handleLobbyLeave(lobbyWithGuest(), "stranger")).toBeNull()
	})

	it("returns null after the game has started", () => {
		const started = { ...lobbyWithGuest(), phase: "setup" as const }
		expect(handleLobbyLeave(started, "p2")).toBeNull()
	})
})

describe("handleKick", () => {
	it("rejects kicks after the game has left lobby", () => {
		const lobby = lobbyWithGuest()
		const started = { ...lobby, phase: "setup" as const }
		const result = runResult(handleKick(started, "host", "p2"))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidActionError")
	})

	it("removes disconnected guests and records a single ban entry", () => {
		const result = runResult(handleKick(lobbyWithGuest(), "host", "p2"))
		expect(result.ok).toBe(true)
		if (!result.ok) throw new Error("expected ok")
		expect(result.value.players.map(p => p.userId)).toEqual(["host"])
		expect(result.value.disconnectedUserIds).toEqual([])
		expect(result.value.bannedUserIds).toEqual(["p2"])
	})

	it("does not duplicate bannedUserIds when the target is already banned", () => {
		const alreadyBanned = { ...lobbyWithGuest(), bannedUserIds: ["p2"] }
		const result = runResult(handleKick(alreadyBanned, "host", "p2"))
		expect(result.ok).toBe(true)
		if (!result.ok) throw new Error("expected ok")
		expect(result.value.bannedUserIds).toEqual(["p2"])
	})
})
