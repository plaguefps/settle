import { describe, expect, it } from "bun:test"
import {
	InvalidSettingsError,
	RoomNotFoundError,
	RoomNotJoinableError,
	StartGameError,
} from "@/shared/errors/lobby"
import { asPlayerId, asRoomId, asUserId } from "../../helpers/test-ids"

describe("RoomNotJoinableError", () => {
	it("reports when the game has already started", () => {
		const error = new RoomNotJoinableError({
			roomId: asRoomId("room-42"),
			playerId: asPlayerId("user-1"),
			roomName: "Catan Night",
			phase: "playing",
		})

		expect(error.message).toBe(
			"Catan Night (ID: room-42) game has already started and cannot be joined in progress.",
		)
	})

	it("reports when the player has been banned", () => {
		const playerId = asPlayerId("user-1")
		const error = new RoomNotJoinableError({
			roomId: asRoomId("room-42"),
			playerId,
			roomName: "Catan Night",
			phase: "lobby",
			bannedUserId: asUserId("user-1"),
		})

		expect(error.message).toBe("You've been banned from Catan Night and cannot rejoin.")
	})

	it("reports when the room is full", () => {
		const error = new RoomNotJoinableError({
			roomId: asRoomId("room-42"),
			playerId: asPlayerId("user-1"),
			roomName: "Catan Night",
			phase: "lobby",
			currentPlayers: 4,
			maxPlayers: 4,
		})

		expect(error.message).toBe("Catan Night (ID: room-42) is currently full and cannot be joined.")
	})
})

describe("StartGameError", () => {
	it("reports when a non-host tries to start the game", () => {
		const error = new StartGameError({
			isHost: false,
			currentPlayers: 4,
			requiredPlayers: 2,
		})

		expect(error.message).toBe("Only the room host may start the game.")
	})

	it("reports when there are not enough players", () => {
		const error = new StartGameError({
			isHost: true,
			currentPlayers: 1,
			requiredPlayers: 2,
		})

		expect(error.message).toBe("Not enough players (1/2) to start the game.")
	})

	it("reports when not all players are ready", () => {
		const error = new StartGameError({
			isHost: true,
			currentPlayers: 4,
			requiredPlayers: 2,
		})

		expect(error.message).toBe("All players need to be ready to start the game.")
	})
})

describe("InvalidSettingsError", () => {
	it("stores the invalid settings field", () => {
		const error = new InvalidSettingsError({ field: "maxPlayers" })

		expect(error._tag).toBe("InvalidSettingsError")
		expect(error.field).toBe("maxPlayers")
		expect(error.message).toBe("Invalid setting: maxPlayers")
	})
})

describe("RoomNotFoundError", () => {
	it("includes the room id in the message", () => {
		const error = new RoomNotFoundError({ roomId: asRoomId("missing-room") })

		expect(error.message).toBe("Room: missing-room was not found")
	})
})
