import { describe, expect } from "bun:test"
import {
	nextLobbyLeaveGeneration,
	resolveLobbyLeaveFinalize,
} from "@/backend/durable-objects/lobby-leave-grace"
import { it } from "../../alchemy-test"

describe("nextLobbyLeaveGeneration", () => {
	it("should start at 1 when no generation exists", () => {
		expect(nextLobbyLeaveGeneration(undefined)).toBe(1)
	})

	it("should increment the current generation", () => {
		expect(nextLobbyLeaveGeneration(1)).toBe(2)
		expect(nextLobbyLeaveGeneration(7)).toBe(8)
	})
})

describe("resolveLobbyLeaveFinalize", () => {
	it("should remove the lobby seat when still in lobby and the user is gone", () => {
		expect(resolveLobbyLeaveFinalize(3, 3, "lobby", false)).toBe("leave_seat")
	})

	it("should skip when the user reconnected", () => {
		expect(resolveLobbyLeaveFinalize(3, 3, "lobby", true)).toBe("skip")
	})

	it("should skip when a newer generation cancelled the leave", () => {
		expect(resolveLobbyLeaveFinalize(3, 4, "lobby", false)).toBe("skip")
	})

	it("should skip when the match started during the grace window", () => {
		expect(resolveLobbyLeaveFinalize(3, 3, "setup", false)).toBe("skip")
		expect(resolveLobbyLeaveFinalize(3, 3, "playing", false)).toBe("skip")
	})
})
