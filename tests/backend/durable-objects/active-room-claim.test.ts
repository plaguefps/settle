import { describe, expect, it } from "bun:test"
import { resolveClaimRoom } from "@/backend/durable-objects/active-room-claim"
import { asRoomId } from "@/shared/types/ids"

const roomA = asRoomId("room-aaaa")
const roomB = asRoomId("room-bbbb")

describe("resolveClaimRoom", () => {
	it("sets active room when none is claimed", () => {
		expect(
			resolveClaimRoom({
				activeRoom: null,
				roomId: roomA,
				roomName: "Alpha",
				mode: "exclusive",
			}),
		).toEqual({
			action: "set",
			activeRoom: { roomId: roomA, roomName: "Alpha" },
			leaveRoomId: null,
		})
	})

	it("keeps membership when claiming the same room", () => {
		const activeRoom = { roomId: roomA, roomName: "Alpha" }
		expect(
			resolveClaimRoom({
				activeRoom,
				roomId: roomA,
				roomName: "Alpha",
				mode: "exclusive",
			}),
		).toEqual({ action: "keep", activeRoom })
	})

	it("rejects a different room in exclusive mode", () => {
		expect(
			resolveClaimRoom({
				activeRoom: { roomId: roomA, roomName: "Alpha" },
				roomId: roomB,
				roomName: "Beta",
				mode: "exclusive",
			}),
		).toEqual({
			action: "reject",
			activeRoom: { roomId: roomA, roomName: "Alpha" },
		})
	})

	it("override-claims a different room and records the room to leave", () => {
		expect(
			resolveClaimRoom({
				activeRoom: { roomId: roomA, roomName: "Alpha" },
				roomId: roomB,
				roomName: "Beta",
				mode: "override",
			}),
		).toEqual({
			action: "set",
			activeRoom: { roomId: roomB, roomName: "Beta" },
			leaveRoomId: roomA,
		})
	})
})
