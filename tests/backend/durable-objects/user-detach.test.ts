import { describe, expect, it } from "bun:test"
import { applyUserDetachMutation, planUserDetach } from "@/backend/durable-objects/user-detach"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { asUserId } from "@/shared/types/ids"

const hostId = asUserId("host-1")
const guestId = asUserId("guest-1")

describe("applyUserDetachMutation", () => {
	it("should remove a seated lobby player", () => {
		// Arrange
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const withGuest = {
			...lobby,
			players: [
				...lobby.players,
				{
					userId: guestId,
					displayName: "Guest",
					isHost: false,
					ready: false,
					color: "#888",
				},
			],
		}

		// Act
		const mutation = applyUserDetachMutation(withGuest, guestId)

		// Assert
		expect(mutation?.kind).toBe("lobby-leave")
		expect(mutation?.next.players.some(p => p.userId === guestId)).toBe(false)
	})

	it("should soft-disconnect an in-game player once on socket-close", () => {
		// Arrange
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const playing = { ...lobby, phase: "playing" as const }

		// Act
		const first = applyUserDetachMutation(playing, hostId, "socket-close")

		// Assert
		expect(first?.kind).toBe("soft-disconnect")
		expect(first?.next.disconnectedUserIds).toContain(hostId)
		expect(applyUserDetachMutation(first!.next, hostId, "socket-close")).toBeNull()
	})

	it("should hand off an in-game seat to a bot on force-override", () => {
		// Arrange
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const playing = {
			...lobby,
			phase: "playing" as const,
			disconnectedUserIds: [hostId],
		}

		// Act
		const mutation = applyUserDetachMutation(playing, hostId, "force-override")

		// Assert
		expect(mutation?.kind).toBe("handoff-to-bot")
		expect(mutation?.next.players.find(p => p.userId === hostId)?.isBot).toBe(true)
		expect(mutation?.next.disconnectedUserIds).not.toContain(hostId)
	})

	it("should not soft-disconnect a handed-off bot seat on the follow-up socket-close", () => {
		// Arrange — mirrors force-override then closeSocketsForUser → handleClose
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const playing = { ...lobby, phase: "playing" as const }
		const handedOff = applyUserDetachMutation(playing, hostId, "force-override")
		expect(handedOff?.kind).toBe("handoff-to-bot")

		// Act
		const afterSocketClose = applyUserDetachMutation(handedOff!.next, hostId, "socket-close")

		// Assert
		expect(afterSocketClose).toBeNull()
		expect(handedOff!.next.players.find(p => p.userId === hostId)?.isBot).toBe(true)
		expect(handedOff!.next.disconnectedUserIds).not.toContain(hostId)
	})

	it("should not hand off a finished-match seat on force-override", () => {
		// Arrange
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const finished = { ...lobby, phase: "finished" as const }

		// Act
		const mutation = applyUserDetachMutation(finished, hostId, "force-override")

		// Assert
		expect(mutation).toBeNull()
	})

	it("should leave the lobby seat on force-override before the match starts", () => {
		// Arrange
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const withGuest = {
			...lobby,
			players: [
				...lobby.players,
				{
					userId: guestId,
					displayName: "Guest",
					isHost: false,
					ready: false,
					color: "#888",
				},
			],
		}

		// Act
		const mutation = applyUserDetachMutation(withGuest, guestId, "force-override")

		// Assert
		expect(mutation?.kind).toBe("lobby-leave")
		expect(mutation?.next.players.some(p => p.userId === guestId)).toBe(false)
	})
})

describe("planUserDetach", () => {
	it("should no-op socket-close while another connection remains", () => {
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const playing = { ...lobby, phase: "playing" as const }

		expect(
			planUserDetach({
				reason: "socket-close",
				state: playing,
				userId: hostId,
				stillConnected: true,
			}),
		).toBeNull()
	})

	it("should soft-disconnect and notify pending reconnect in an active match", () => {
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const playing = { ...lobby, phase: "playing" as const }

		const plan = planUserDetach({
			reason: "socket-close",
			state: playing,
			userId: hostId,
			stillConnected: false,
		})

		expect(plan?.mutation?.kind).toBe("soft-disconnect")
		expect(plan?.epilogue).toEqual([
			{
				type: "notify",
				body: {
					type: "room_disconnected",
					payload: { roomId: playing.roomId, roomName: playing.name },
				},
			},
		])
		expect(plan?.runBots).toBe(false)
	})

	it("should release membership on lobby socket-close", () => {
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")

		const plan = planUserDetach({
			reason: "socket-close",
			state: lobby,
			userId: hostId,
			stillConnected: false,
		})

		expect(plan?.mutation?.kind).toBe("lobby-leave")
		expect(plan?.epilogue).toEqual([{ type: "release" }])
	})

	it("should hand off, notify, close, and release on force-override", () => {
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")
		const playing = { ...lobby, phase: "playing" as const }

		const plan = planUserDetach({
			reason: "force-override",
			state: playing,
			userId: hostId,
			stillConnected: false,
		})

		expect(plan?.mutation?.kind).toBe("handoff-to-bot")
		expect(plan?.epilogue.map(s => s.type)).toEqual(["notify", "closeSockets", "release"])
		expect(plan?.runBots).toBe(true)
	})

	it("should close then notify then release on kick without mutating seats", () => {
		const lobby = createInitialGameStateForTest("room-1", "Test", "host-1", "Host")

		const plan = planUserDetach({
			reason: "kick",
			state: lobby,
			userId: guestId,
			stillConnected: false,
		})

		expect(plan?.mutation).toBeNull()
		expect(plan?.epilogue.map(s => s.type)).toEqual(["closeSockets", "notify", "release"])
		expect(plan?.runBots).toBe(false)
	})
})
