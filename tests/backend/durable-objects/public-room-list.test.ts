import { describe, expect } from "bun:test"
import {
	lobbyRegistryAdvertisementKey,
	registryRowsToPublicRooms,
	shouldAdvertisePublicRoom,
	shouldIncludeRegisteredPublicRoom,
} from "@/backend/durable-objects/public-room-list"
import { it } from "../../alchemy-test"
import { rid } from "../../helpers/test-ids"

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

describe("lobbyRegistryAdvertisementKey", () => {
	const base = {
		roomId: rid("room-1"),
		name: "Table",
		hostName: "Host",
		isPublic: true,
		phase: "lobby" as const,
		playerCount: 2,
		maxPlayers: 4,
		settings: { victoryPoints: 10, turnTimerSeconds: 60 },
	}

	it("is stable for identical lobby listing fields", () => {
		expect(lobbyRegistryAdvertisementKey(base)).toBe(lobbyRegistryAdvertisementKey({ ...base }))
	})

	it("changes when player count, visibility, or settings change", () => {
		const listed = lobbyRegistryAdvertisementKey(base)
		expect(lobbyRegistryAdvertisementKey({ ...base, playerCount: 3 })).not.toBe(listed)
		expect(lobbyRegistryAdvertisementKey({ ...base, isPublic: false })).not.toBe(listed)
		expect(
			lobbyRegistryAdvertisementKey({
				...base,
				settings: { victoryPoints: 12, turnTimerSeconds: 60 },
			}),
		).not.toBe(listed)
	})

	it("collapses all non-advertised states to the same unlisted key", () => {
		const unlisted = lobbyRegistryAdvertisementKey({ ...base, phase: "playing" })
		expect(unlisted).toBe(`unlisted:${base.roomId}`)
		expect(lobbyRegistryAdvertisementKey({ ...base, phase: "setup" })).toBe(unlisted)
		expect(lobbyRegistryAdvertisementKey({ ...base, isPublic: false })).toBe(unlisted)
		expect(lobbyRegistryAdvertisementKey({ ...base, playerCount: 0 })).toBe(unlisted)
		// In-game field noise must not create a new registry write.
		expect(
			lobbyRegistryAdvertisementKey({
				...base,
				phase: "playing",
				playerCount: 3,
				name: "Other",
				hostName: "Someone",
				settings: { victoryPoints: 15, turnTimerSeconds: 30 },
			}),
		).toBe(unlisted)
	})

	it("changes when leaving lobby for a started match", () => {
		const lobbyKey = lobbyRegistryAdvertisementKey(base)
		expect(lobbyRegistryAdvertisementKey({ ...base, phase: "setup" })).not.toBe(lobbyKey)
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
				roomId: rid("open-room"),
				name: "Open",
				hostName: "Host",
				playerCount: 2,
				maxPlayers: 4,
				settings: defaultSettings,
			},
			{
				roomId: rid("full-room"),
				name: "Full",
				hostName: "Host",
				playerCount: 4,
				maxPlayers: 4,
				settings: defaultSettings,
			},
			{
				roomId: rid("empty-room"),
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
