import { describe, expect, it } from "vitest"
import { GameRoomDO } from "@/durable-objects/game-room"

describe("GameRoomDO.shouldAdvertisePublicRoom", () => {
	it("requires public lobby rooms with at least one player", () => {
		expect(
			GameRoomDO.shouldAdvertisePublicRoom({ isPublic: true, phase: "lobby", playerCount: 2 }),
		).toBe(true)
	})

	it("rejects non-public rooms", () => {
		expect(
			GameRoomDO.shouldAdvertisePublicRoom({ isPublic: false, phase: "lobby", playerCount: 2 }),
		).toBe(false)
	})

	it("rejects rooms after the game has started", () => {
		expect(
			GameRoomDO.shouldAdvertisePublicRoom({ isPublic: true, phase: "setup", playerCount: 2 }),
		).toBe(false)
		expect(
			GameRoomDO.shouldAdvertisePublicRoom({ isPublic: true, phase: "playing", playerCount: 2 }),
		).toBe(false)
	})

	it("rejects empty lobby rooms", () => {
		expect(
			GameRoomDO.shouldAdvertisePublicRoom({ isPublic: true, phase: "lobby", playerCount: 0 }),
		).toBe(false)
	})
})
