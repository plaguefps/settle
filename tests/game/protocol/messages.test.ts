import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { createEnvelope, parseGameAction, parseMessage } from "@/game/protocol/messages"

describe("createEnvelope", () => {
	it("builds a versioned wire envelope", () => {
		expect(createEnvelope("action", "toggle_ready", {}, "req-1")).toEqual({
			v: 1,
			type: "action",
			name: "toggle_ready",
			payload: {},
			requestId: "req-1",
		})
	})
})

describe("parseGameAction", () => {
	it("accepts valid lobby actions", () => {
		const result = parseGameAction("toggle_ready", {}, "lobby")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value).toEqual({ type: "toggle_ready" })
	})

	it("merges payload fields into the action", () => {
		const result = parseGameAction("build_road", { edgeId: 12 }, "playing")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value).toEqual({ type: "build_road", edgeId: 12 })
	})

	it("parses kick_player with target id in lobby", () => {
		const result = parseGameAction("kick_player", { playerId: "p2" }, "lobby")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value).toEqual({ type: "kick_player", playerId: "p2" })
	})

	it("parses update_settings with partial room settings in lobby", () => {
		const result = parseGameAction(
			"update_settings",
			{ settings: { turnTimerSeconds: 75 } },
			"lobby",
		)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.type).toBe("update_settings")
		if (result.value.type !== "update_settings") return
		expect(result.value.settings.turnTimerSeconds).toBe(75)
	})

	it("rejects update_settings with out-of-range turn timer", () => {
		const result = parseGameAction(
			"update_settings",
			{ settings: { turnTimerSeconds: 5 } },
			"lobby",
		)
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) return
		expect(result.error._tag).toBe("InvalidActionError")
	})

	it("returns InvalidActionError for malformed payloads", () => {
		const result = parseGameAction("build_road", { edgeId: "not-a-number" }, "playing")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) return
		expect(result.error._tag).toBe("InvalidActionError")
		expect(result.error.action).toBe("build_road")
		expect(result.error.phase).toBe("playing")
		expect(result.error.reason).toBe("Invalid payload")
	})
})

describe("parseMessage", () => {
	it("parses a valid JSON envelope", () => {
		const raw = JSON.stringify(createEnvelope("event", "state_update", { phase: "lobby" }))
		expect(parseMessage(raw)).toEqual({
			v: 1,
			type: "event",
			name: "state_update",
			payload: { phase: "lobby" },
			requestId: undefined,
		})
	})

	it("returns null for invalid JSON", () => {
		expect(parseMessage("{not json")).toBeNull()
	})

	it("returns null when envelope schema does not match", () => {
		expect(
			parseMessage(JSON.stringify({ v: 2, type: "action", name: "x", payload: {} })),
		).toBeNull()
	})
})
