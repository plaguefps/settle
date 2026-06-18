import { describe, expect, it } from "bun:test"
import {
	registryRowsToPublicRooms,
	shouldAdvertisePublicRoom,
	shouldIncludeRegisteredPublicRoom,
} from "@/backend/durable-objects/public-room-list"
import { asRoomId } from "../../helpers/test-ids"

describe("shouldAdvertisePublicRoom", () => {
	it("requires public lobby rooms with at least one player", () => {
		expect(shouldAdvertisePublicRoom({ isPublic: true, phase: "lobby", playerCount: 2 })).toBe(true)
	})

	it("rejects non-public rooms", () => {
		expect(shouldAdvertisePublicRoom({ isPublic: false, phase: "lobby", playerCount: 2 })).toBe(
			false,
		)
	})

	it("rejects rooms after the game has started", () => {
		expect(shouldAdvertisePublicRoom({ isPublic: true, phase: "setup", playerCount: 2 })).toBe(
			false,
		)
		expect(shouldAdvertisePublicRoom({ isPublic: true, phase: "playing", playerCount: 2 })).toBe(
			false,
		)
	})

	it("rejects empty lobby rooms", () => {
		expect(shouldAdvertisePublicRoom({ isPublic: true, phase: "lobby", playerCount: 0 })).toBe(
			false,
		)
	})
})

describe("shouldIncludeRegisteredPublicRoom", () => {
	it("includes joinable rooms", () => {
		expect(shouldIncludeRegisteredPublicRoom({ playerCount: 2, maxPlayers: 4 })).toBe(true)
	})

	it("excludes empty and full rooms", () => {
		expect(shouldIncludeRegisteredPublicRoom({ playerCount: 0, maxPlayers: 4 })).toBe(false)
		expect(shouldIncludeRegisteredPublicRoom({ playerCount: 4, maxPlayers: 4 })).toBe(false)
	})
})

describe("registryRowsToPublicRooms", () => {
	const defaultSettings = { victoryPoints: 10, turnTimerSeconds: 60 }

	it("matches LobbyRegistry.listRooms joinable-room filtering", () => {
		const rows = [
			{
				roomId: asRoomId("open-room"),
				name: "Open",
				hostName: "Host",
				playerCount: 2,
				maxPlayers: 4,
				settings: defaultSettings,
			},
			{
				roomId: asRoomId("full-room"),
				name: "Full",
				hostName: "Host",
				playerCount: 4,
				maxPlayers: 4,
				settings: defaultSettings,
			},
			{
				roomId: asRoomId("empty-room"),
				name: "Empty",
				hostName: "Host",
				playerCount: 0,
				maxPlayers: 4,
				settings: defaultSettings,
			},
		]

		expect(registryRowsToPublicRooms(rows)).toEqual([rows[0]!])
	})
})
