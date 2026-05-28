import { describe, expect, it } from "bun:test"
import {
	formatAppError,
	insufficientPiecesError,
	insufficientResourcesError,
	invalidActionError,
	notYourTurnError,
} from "@/errors/game"
import {
	minPlayersError,
	playerBannedFromRoomError,
	roomFullError,
	roomNotFoundError,
	roomNotJoinableError,
} from "@/errors/lobby"
import { ValidationError } from "@/errors/validation"
import { addResources, emptyHand } from "@/game/types"

describe("formatAppError", () => {
	it("returns null for null input", () => {
		expect(formatAppError(null)).toBeNull()
	})

	it("returns explicit message when present", () => {
		const error = invalidActionError({
			action: "roll_dice",
			reason: "Already rolled",
			phase: "playing",
		})
		expect(formatAppError(error)).toBe("Already rolled")
	})

	it("formats insufficient resources with per-resource detail", () => {
		const have = addResources(emptyHand(), { lumber: 1, brick: 2 })
		const needed = addResources(emptyHand(), { lumber: 3, ore: 1 })
		const error = insufficientResourcesError(needed, have)
		const message = formatAppError(error)
		expect(message).toContain("Insufficient resources")
		expect(message).toContain("3 lumber")
		expect(message).toContain("have 1")
		expect(message).toContain("1 ore")
		expect(message).toContain("have 0")
	})

	it("formats insufficient pieces using piece name and supply count", () => {
		const error = insufficientPiecesError("road", 0)
		expect(formatAppError(error)).toBe("No road pieces left in your supply (0 remaining)")
	})

	it("falls back to reason when message is empty", () => {
		const error = notYourTurnError("p1")
		expect(formatAppError(error)).toBe("It is not your turn")
	})

	it("falls back to error tag when message is empty", () => {
		expect(formatAppError(new ValidationError({ message: "" }))).toBe("ValidationError")
	})
})

describe("lobby error factories", () => {
	it("sets joinable-room messages from phase", () => {
		const error = roomNotJoinableError("room-1", "playing")
		expect(error.message).toBe("Cannot join: the game has already started (playing)")
		expect(formatAppError(error)).toBe(error.message)
	})

	it("sets room full message from capacity", () => {
		const error = roomFullError("room-2", 4)
		expect(error.message).toBe("Room is full (4 players max)")
	})

	it("sets room not found message from id", () => {
		const error = roomNotFoundError("missing-room")
		expect(error.message).toBe("Room missing-room was not found")
	})

	it("sets min players message from counts", () => {
		const error = minPlayersError(1, 2)
		expect(error.message).toBe("Need at least 2 players to start (currently 1)")
	})

	it("sets banned-player message for kicked users rejoining", () => {
		const error = playerBannedFromRoomError("room-3")
		expect(error.message).toBe("You were removed from this room and cannot rejoin")
		expect(formatAppError(error)).toBe(error.message)
	})
})
