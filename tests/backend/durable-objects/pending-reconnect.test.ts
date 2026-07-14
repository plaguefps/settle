import { describe, expect, it } from "bun:test"
import {
	disconnectMembershipAction,
	shouldClearPendingReconnectOnPhaseCommit,
} from "@/backend/durable-objects/pending-reconnect"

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

describe("disconnectMembershipAction", () => {
	it("releases active membership in lobby or finished", () => {
		expect(disconnectMembershipAction("lobby")).toBe("release")
		expect(disconnectMembershipAction("finished")).toBe("release")
	})

	it("offers pending reconnect during an in-progress match", () => {
		expect(disconnectMembershipAction("setup")).toBe("pending-reconnect")
		expect(disconnectMembershipAction("playing")).toBe("pending-reconnect")
	})
})
