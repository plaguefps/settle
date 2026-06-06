import { describe, expect, it } from "bun:test"
import { getAgentAccessPolicy } from "@/shared/types/agent-access"

describe("getAgentAccessPolicy", () => {
	it("does not require identity for the lobby registry", () => {
		expect(getAgentAccessPolicy("lobby-registry")).toEqual({
			requiresIdentity: false,
			enforceInstanceMatch: false,
		})
	})

	it("requires identity for game rooms and user sessions", () => {
		expect(getAgentAccessPolicy("game-room")).toEqual({
			requiresIdentity: true,
			enforceInstanceMatch: false,
		})
		expect(getAgentAccessPolicy("user-session")).toEqual({
			requiresIdentity: true,
			enforceInstanceMatch: true,
		})
	})

	it("defaults unknown agents to open access", () => {
		expect(getAgentAccessPolicy("future-agent")).toEqual({
			requiresIdentity: false,
			enforceInstanceMatch: false,
		})
	})
})
