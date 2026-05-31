import type { ResourceHand } from "@/game/types"
import { describe, expect, it } from "bun:test"
import {
	BoardGenerationError,
	InsufficientPiecesError,
	InsufficientResourcesError,
	InvalidActionError,
	InvalidPlacementError,
	NotYourTurnError,
	WrongPhaseError,
} from "@/errors/game"

const emptyHand = (): ResourceHand => ({
	lumber: 0,
	brick: 0,
	wool: 0,
	grain: 0,
	ore: 0,
})

describe("InvalidActionError", () => {
	it("includes the action and reason in the message", () => {
		const error = new InvalidActionError({
			action: "roll_dice",
			phase: "playing",
			reason: "Already rolled",
		})

		expect(error.message).toBe("Invalid action: roll_dice. Already rolled")
	})
})

describe("WrongPhaseError", () => {
	it("includes the expected and actual phases in the message", () => {
		const error = new WrongPhaseError({
			expected: "playing",
			actual: "lobby",
		})

		expect(error.message).toBe('Expected phase "playing", but game is in "lobby"')
	})
})

describe("NotYourTurnError", () => {
	it("returns a fixed user-facing message", () => {
		const error = new NotYourTurnError({ playerId: "player-1" })

		expect(error.message).toBe("Not Your Turn.")
	})
})

describe("InsufficientResourcesError", () => {
	it("lists each missing resource with needed and current counts", () => {
		const error = new InsufficientResourcesError({
			needed: { lumber: 2, brick: 1, wool: 0, grain: 0, ore: 0 },
			have: { lumber: 1, brick: 0, wool: 0, grain: 0, ore: 0 },
		})

		expect(error.message).toBe("Insufficient resources: need 2 lumber (have 1), 1 brick (have 0)")
	})

	it("returns a generic message when no resources are missing", () => {
		const error = new InsufficientResourcesError({
			needed: emptyHand(),
			have: emptyHand(),
		})

		expect(error.message).toBe("Insufficient Resources")
	})
})

describe("InsufficientPiecesError", () => {
	it("includes the piece type in the message", () => {
		const error = new InsufficientPiecesError({ piece: "road" })

		expect(error.message).toBe("You don't have any road pieces left.")
	})
})

describe("InvalidPlacementError", () => {
	it("includes the piece type and reason in the message", () => {
		const error = new InvalidPlacementError({
			piece: "settlement",
			reason: "must connect to your road network",
		})

		expect(error.message).toBe("Cannot place settlement here: must connect to your road network.")
	})
})

describe("BoardGenerationError", () => {
	it("stores the generation failure reason", () => {
		const error = new BoardGenerationError({
			reason: "Generated board has invalid terrain distribution",
		})

		expect(error._tag).toBe("BoardGenerationError")
		expect(error.reason).toBe("Generated board has invalid terrain distribution")
		expect(error.message).toBe("")
	})
})
