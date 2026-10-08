import { describe, expect } from "bun:test"
import { isRoomPath } from "../../scripts/drive-settle"
import { it } from "../alchemy-test"

describe("isRoomPath", () => {
	it("accepts /room/ plus an id and rejects /", () => {
		expect(isRoomPath("/room/7f3a")).toBe(true)
		expect(isRoomPath("/")).toBe(false)
	})
})
