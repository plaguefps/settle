import { describe, expect } from "bun:test"
import {
	shouldClearPendingReconnectOnPhaseCommit,
	shouldOfferPendingReconnectOnDisconnect,
} from "@/backend/durable-objects/pending-reconnect"
import { it } from "../../alchemy-test"

describe("shouldClearPendingReconnectOnPhaseCommit", () => {
	it("clears when a match first enters finished phase", () => {
		expect(shouldClearPendingReconnectOnPhaseCommit("playing", "finished")).toBe(true)
		expect(shouldClearPendingReconnectOnPhaseCommit("setup", "finished")).toBe(true)
	})

	it("does not clear on initial commit or when already finished", () => {
		expect(shouldClearPendingReconnectOnPhaseCommit(undefined, "finished")).toBe(false)
		expect(shouldClearPendingReconnectOnPhaseCommit("finished", "finished")).toBe(false)
		expect(shouldClearPendingReconnectOnPhaseCommit("playing", "playing")).toBe(false)
	})
})

describe("shouldOfferPendingReconnectOnDisconnect", () => {
	it("offers reconnect during setup and playing", () => {
		expect(shouldOfferPendingReconnectOnDisconnect("setup")).toBe(true)
		expect(shouldOfferPendingReconnectOnDisconnect("playing")).toBe(true)
	})

	it("does not offer reconnect in lobby or after the match ends", () => {
		expect(shouldOfferPendingReconnectOnDisconnect("lobby")).toBe(false)
		expect(shouldOfferPendingReconnectOnDisconnect("finished")).toBe(false)
	})
})
