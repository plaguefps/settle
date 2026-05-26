import { describe, expect, it } from "vitest"
import { LobbyRegistryDO } from "@/durable-objects/lobby-registry"

describe("LobbyRegistryDO.shouldIncludeRegisteredPublicRoom", () => {
	it("includes joinable rooms", () => {
		expect(
			LobbyRegistryDO.shouldIncludeRegisteredPublicRoom({ playerCount: 2, maxPlayers: 4 }),
		).toBe(true)
	})

	it("excludes empty and full rooms", () => {
		expect(
			LobbyRegistryDO.shouldIncludeRegisteredPublicRoom({ playerCount: 0, maxPlayers: 4 }),
		).toBe(false)
		expect(
			LobbyRegistryDO.shouldIncludeRegisteredPublicRoom({ playerCount: 4, maxPlayers: 4 }),
		).toBe(false)
	})
})
