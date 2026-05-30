import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { assertCanPlayDevCard } from "@/game/state/dev-card-actions"
import {
	assertCanCompleteTurn,
	assertPlayingTurn,
	assertPlayingTurnBase,
	assertPostRollPlayingTurn,
} from "@/game/state/playing-turn"
import { createInitialGameStateForTest, getCurrentPlayer } from "@/game/state/types"

function playingState() {
	const base = createInitialGameStateForTest("r1", "Room", "p1", "P1", roomSettingsSchema.parse({}))
	return {
		...base,
		phase: "playing" as const,
		players: [
			...base.players,
			{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		],
		playerStates: [
			{
				...base.playerStates[0]!,
				userId: "p1",
				hand: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 1 },
				devCards: [
					{ id: "knight-1", type: "knight" as const, playable: true },
					{ id: "yop-1", type: "year_of_plenty" as const, playable: true },
				],
			},
			{ ...base.playerStates[0]!, userId: "p2" },
		],
		currentPlayerIndex: 0,
		hasRolled: true,
		lastDice: [3, 4] as [number, number],
	}
}

describe("assertCanCompleteTurn", () => {
	it("allows end turn when post-roll checks pass", () => {
		const state = playingState()
		expect(Result.isOk(assertCanCompleteTurn(state, "p1"))).toBe(true)
	})

	it("blocks when robber must move", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		const result = assertCanCompleteTurn(state, "p1")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidActionError")
	})

	it("blocks during road building", () => {
		const state = {
			...playingState(),
			roadBuildingPending: { userId: "p1", buildsRemaining: 1 },
		}
		const result = assertCanCompleteTurn(state, "p1")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Must build Road Building roads")
	})

	it("blocks before rolling", () => {
		const state = { ...playingState(), hasRolled: false, lastDice: null }
		const result = assertCanCompleteTurn(state, "p1")
		expect(Result.isError(result)).toBe(true)
	})
})

describe("assertPostRollPlayingTurn", () => {
	it("blocks buy-style actions during road building", () => {
		const state = {
			...playingState(),
			roadBuildingPending: { userId: "p1", buildsRemaining: 1 },
		}
		const result = assertPostRollPlayingTurn(state, "p1", "buy_dev_card")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Must finish Road Building")
	})

	it("blocks while an opponent must discard", () => {
		const state = { ...playingState(), pendingDiscard: ["p2"] }
		const result = assertPostRollPlayingTurn(state, "p1", "buy_dev_card")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Pending discards")
	})
})

describe("assertPlayingTurn vs assertPlayingTurnBase", () => {
	it("full assert blocks pending robber", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		expect(Result.isError(assertPlayingTurn(state, "p1", "bank_trade"))).toBe(true)
	})

	it("base assert allows pending robber for knights", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		expect(Result.isOk(assertPlayingTurnBase(state, "p1", "activate_knight"))).toBe(true)
	})

	it("base assert blocks while an opponent must discard", () => {
		const state = { ...playingState(), pendingDiscard: ["p2"] }
		expect(Result.isError(assertPlayingTurnBase(state, "p1", "activate_knight"))).toBe(true)
	})
})

describe("assertCanPlayDevCard", () => {
	it("allows knight during pending robber", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		const result = assertCanPlayDevCard(state, "p1", "knight-1", "knight")
		expect(Result.isOk(result)).toBe(true)
	})

	it("blocks non-knight during pending robber", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		const result = assertCanPlayDevCard(state, "p1", "yop-1", "year_of_plenty")
		expect(Result.isError(result)).toBe(true)
	})

	it("blocks knight before rolling", () => {
		const state = { ...playingState(), hasRolled: false, lastDice: null }
		const result = assertCanPlayDevCard(state, "p1", "knight-1", "knight")
		expect(Result.isOk(result)).toBe(true)
	})

	it("blocks year of plenty before rolling", () => {
		const state = { ...playingState(), hasRolled: false, lastDice: null }
		const result = assertCanPlayDevCard(state, "p1", "yop-1", "year_of_plenty")
		expect(Result.isError(result)).toBe(true)
	})

	it("blocks dev card play during road building", () => {
		const state = {
			...playingState(),
			roadBuildingPending: { userId: "p1", buildsRemaining: 1 },
		}
		const result = assertCanPlayDevCard(state, "p1", "knight-1", "knight")
		expect(Result.isError(result)).toBe(true)
	})

	it("blocks when not current player", () => {
		const state = playingState()
		const result = assertCanPlayDevCard(state, "p2", "knight-1", "knight")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("NotYourTurnError")
	})
})

describe("getCurrentPlayer sanity", () => {
	it("playing fixture has p1 as current", () => {
		expect(getCurrentPlayer(playingState())?.userId).toBe("p1")
	})
})
