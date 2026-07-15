import { describe, expect, it } from "bun:test"
import { createRoomId, createUuid } from "@/shared/types/ids"

describe("createUuid", () => {
	it("should mint a version-7 UUID string", () => {
		const id = createUuid()

		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
	})
})

describe("createRoomId", () => {
	it("should mint an 8-character hex room id", () => {
		const roomId = createRoomId()

		expect(roomId).toMatch(/^[0-9a-f]{8}$/i)
	})

	it("should mint unique ids across rapid successive creates", () => {
		const ids = Array.from({ length: 64 }, () => createRoomId())

		expect(new Set(ids).size).toBe(ids.length)
	})
})
