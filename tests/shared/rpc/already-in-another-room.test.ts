import { describe, expect, it } from "bun:test"
import { AlreadyInAnotherRoomError } from "@/shared/errors/lobby"
import { getAlreadyInAnotherRoomError } from "@/shared/rpc/presentation"
import { asRoomId } from "@/shared/types/ids"

describe("getAlreadyInAnotherRoomError", () => {
	it("extracts room fields from the tagged error", () => {
		const error = new AlreadyInAnotherRoomError({
			roomId: asRoomId("room-1"),
			roomName: "Coastal",
		})
		expect(getAlreadyInAnotherRoomError(error)).toEqual({
			roomId: asRoomId("room-1"),
			roomName: "Coastal",
		})
	})

	it("returns null for unrelated errors", () => {
		expect(getAlreadyInAnotherRoomError(new Error("nope"))).toBeNull()
		expect(getAlreadyInAnotherRoomError({ _tag: "RoomFullError" })).toBeNull()
	})
})
