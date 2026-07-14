import { describe, expect, it } from "bun:test"
import {
	decodeReconnectTokenPayload,
	RECONNECT_SUPERSEDED_CLOSE_CODE,
	RECONNECT_SUPERSEDED_REASON,
} from "@/shared/game/protocol/reconnect"
import { asReconnectToken } from "@/shared/types/ids"

describe("decodeReconnectTokenPayload", () => {
	it("decodes a valid token payload", () => {
		const token = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
		expect(decodeReconnectTokenPayload({ token })).toEqual(asReconnectToken(token))
	})

	it("returns null for malformed payloads", () => {
		expect(decodeReconnectTokenPayload(null)).toBeNull()
		expect(decodeReconnectTokenPayload({})).toBeNull()
		expect(decodeReconnectTokenPayload({ token: 1 })).toBeNull()
	})
})

describe("reconnect superseded close contract", () => {
	it("uses a single application close code for reject and takeover", () => {
		expect(RECONNECT_SUPERSEDED_CLOSE_CODE).toBe(4000)
		expect(RECONNECT_SUPERSEDED_REASON).toBe("Superseded")
	})
})
