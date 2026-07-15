import { describe, expect, it } from "bun:test"
import { createRoomId } from "@/shared/types/ids"

const UUID_V7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe("createRoomId", () => {
	it("should mint a full UUIDv7 room id", () => {
		expect(createRoomId()).toMatch(UUID_V7_RE)
	})

	it("should mint unique ids across rapid successive creates", () => {
		const ids = Array.from({ length: 64 }, () => createRoomId())

		expect(new Set(ids).size).toBe(ids.length)
	})
})
