import { describe, expect } from "bun:test"
import { Option } from "effect"
import {
	decodeUserSessionSocketMessage,
	encodeUserSessionSocketMessage,
} from "@/shared/game/protocol/session-socket"
import { it } from "../../../alchemy-test"
import { rid } from "../../../helpers/test-ids"

const pending = { roomId: rid("room-1"), roomName: "Table" }

describe("user session socket messages", () => {
	it("decodes a pending room frame", () => {
		const decoded = decodeUserSessionSocketMessage(
			'{"pendingRoom":{"roomId":"room-1","roomName":"Table"}}',
		)
		expect(Option.isSome(decoded) ? decoded.value.pendingRoom : null).toEqual(pending)
	})

	it("rejects a non-json frame and accepts a cleared room", () => {
		expect(Option.isNone(decodeUserSessionSocketMessage("not-json"))).toBe(true)
		const cleared = decodeUserSessionSocketMessage('{"pendingRoom":null}')
		expect(Option.isSome(cleared) ? cleared.value.pendingRoom : "missing").toBe(null)
	})

	it("encodes a pending room as one json object", () => {
		expect(encodeUserSessionSocketMessage({ pendingRoom: pending })).toBe(
			'{"pendingRoom":{"roomId":"room-1","roomName":"Table"}}',
		)
	})
})
