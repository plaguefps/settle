import { describe, expect, it } from "bun:test"
import {
	RECONNECT_SUPERSEDED_CLOSE_CODE,
	resolveReconnectSession,
} from "@/backend/durable-objects/reconnect-session"
import { asReconnectToken } from "@/shared/types/ids"

const tokenA = asReconnectToken("11111111-1111-1111-1111-111111111111")
const tokenB = asReconnectToken("22222222-2222-2222-2222-222222222222")

describe("resolveReconnectSession", () => {
	it("mints a new token on first connect with no other connections", () => {
		const decision = resolveReconnectSession({
			presentedToken: null,
			activeToken: null,
			hasOtherConnections: false,
		})
		expect(decision.action).toBe("accept")
		if (decision.action !== "accept") return
		expect(decision.closeOthers).toBe(true)
		expect(decision.reconnectToken).toBeTruthy()
		expect(decision.reconnectToken).not.toBe(tokenA)
	})

	it("reuses the active token when the presented token matches", () => {
		const decision = resolveReconnectSession({
			presentedToken: tokenA,
			activeToken: tokenA,
			hasOtherConnections: true,
		})
		expect(decision).toEqual({
			action: "accept",
			reconnectToken: tokenA,
			closeOthers: true,
		})
	})

	it("takes over with a new mint when no token is presented while others exist", () => {
		const decision = resolveReconnectSession({
			presentedToken: null,
			activeToken: tokenA,
			hasOtherConnections: true,
		})
		expect(decision.action).toBe("accept")
		if (decision.action !== "accept") return
		expect(decision.closeOthers).toBe(true)
		expect(decision.reconnectToken).not.toBe(tokenA)
	})

	it("rejects a mismatched token while another session is live", () => {
		const decision = resolveReconnectSession({
			presentedToken: tokenB,
			activeToken: tokenA,
			hasOtherConnections: true,
		})
		expect(decision).toEqual({
			action: "reject",
			code: RECONNECT_SUPERSEDED_CLOSE_CODE,
			reason: "Superseded",
		})
	})

	it("mints a fresh token after full disconnect even if a stale token is presented", () => {
		const decision = resolveReconnectSession({
			presentedToken: tokenA,
			activeToken: null,
			hasOtherConnections: false,
		})
		expect(decision.action).toBe("accept")
		if (decision.action !== "accept") return
		expect(decision.closeOthers).toBe(true)
		expect(decision.reconnectToken).not.toBe(tokenA)
	})
})
