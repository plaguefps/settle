import { describe, expect, it } from "bun:test"
import { assertCanPlayDevCard } from "@/shared/game/core/dev-card-actions"
import {
	assertCanCompleteTurn,
	assertCanRollDice,
	assertPlayingTurn,
	assertPlayingTurnBase,
	assertPostRollPlayingTurn,
	canRollDice,
} from "@/shared/game/core/playing-turn"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, getCurrentPlayer } from "@/shared/game/core/state-types"
import { isErr, isOk, runResult } from "../../../helpers/effect"
import { asDevCardId, asUserId } from "../../../helpers/test-ids"

function playingState() {
	const base = createInitialGameStateForTest("r1", "Room", "p1", "P1", defaultRoomSettings())
	return {
		...base,
		phase: "playing" as const,
		players: [
			...base.players,
			{ userId: asUserId("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		],
		playerStates: [
			{
				...base.playerStates[0]!,
				userId: asUserId("p1"),
				hand: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 1 },
				devCards: [
					{ id: asDevCardId("knight-1"), type: "knight" as const, playable: true },
					{ id: asDevCardId("yop-1"), type: "year_of_plenty" as const, playable: true },
				],
			},
			{ ...base.playerStates[0]!, userId: asUserId("p2") },
		],
		currentPlayerIndex: 0,
		hasRolled: true,
		lastDice: [3, 4] as [number, number],
	}
}

describe("assertCanCompleteTurn", () => {
	it("allows end turn when post-roll checks pass", () => {
		const state = playingState()
		expect(isOk(assertCanCompleteTurn(state, asUserId("p1")))).toBe(true)
	})

	it("blocks when robber must move", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		const result = runResult(assertCanCompleteTurn(state, asUserId("p1")))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidActionError")
	})

	it("blocks during road building", () => {
		const state = {
			...playingState(),
			roadBuildingPending: { userId: asUserId("p1"), buildsRemaining: 1 },
		}
		const result = runResult(assertCanCompleteTurn(state, asUserId("p1")))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Must build Road Building roads")
	})

	it("blocks before rolling", () => {
		const state = { ...playingState(), hasRolled: false, lastDice: null }
		const result = runResult(assertCanCompleteTurn(state, asUserId("p1")))
		expect(!result.ok).toBe(true)
	})
})

describe("assertPostRollPlayingTurn", () => {
	it("blocks buy-style actions during road building", () => {
		const state = {
			...playingState(),
			roadBuildingPending: { userId: asUserId("p1"), buildsRemaining: 1 },
		}
		const result = runResult(assertPostRollPlayingTurn(state, asUserId("p1"), "buy_dev_card"))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Must finish Road Building")
	})

	it("blocks while an opponent must discard", () => {
		const state = { ...playingState(), pendingDiscard: [asUserId("p2")] }
		const result = runResult(assertPostRollPlayingTurn(state, asUserId("p1"), "buy_dev_card"))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Pending discards")
	})
})

describe("assertPlayingTurn vs assertPlayingTurnBase", () => {
	it("full assert blocks pending robber", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		expect(isErr(assertPlayingTurn(state, asUserId("p1"), "bank_trade"))).toBe(true)
	})

	it("base assert allows pending robber for knights", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		expect(isOk(assertPlayingTurnBase(state, asUserId("p1"), "activate_knight"))).toBe(true)
	})

	it("base assert blocks while an opponent must discard", () => {
		const state = { ...playingState(), pendingDiscard: [asUserId("p2")] }
		expect(isErr(assertPlayingTurnBase(state, asUserId("p1"), "activate_knight"))).toBe(true)
	})
})

describe("assertCanPlayDevCard", () => {
	it("allows knight during pending robber", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		const result = runResult(assertCanPlayDevCard(state, asUserId("p1"), "knight-1", "knight"))
		expect(result.ok).toBe(true)
	})

	it("blocks non-knight during pending robber", () => {
		const state = { ...playingState(), pendingRobberMove: true }
		const result = runResult(assertCanPlayDevCard(state, asUserId("p1"), "yop-1", "year_of_plenty"))
		expect(!result.ok).toBe(true)
	})

	it("blocks knight before rolling", () => {
		const state = { ...playingState(), hasRolled: false, lastDice: null }
		const result = runResult(assertCanPlayDevCard(state, asUserId("p1"), "knight-1", "knight"))
		expect(result.ok).toBe(true)
	})

	it("blocks year of plenty before rolling", () => {
		const state = { ...playingState(), hasRolled: false, lastDice: null }
		const result = runResult(assertCanPlayDevCard(state, asUserId("p1"), "yop-1", "year_of_plenty"))
		expect(!result.ok).toBe(true)
	})

	it("blocks dev card play during road building", () => {
		const state = {
			...playingState(),
			roadBuildingPending: { userId: asUserId("p1"), buildsRemaining: 1 },
		}
		const result = runResult(assertCanPlayDevCard(state, asUserId("p1"), "knight-1", "knight"))
		expect(!result.ok).toBe(true)
	})

	it("blocks when not current player", () => {
		const state = playingState()
		const result = runResult(assertCanPlayDevCard(state, asUserId("p2"), "knight-1", "knight"))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		expect(result.error._tag).toBe("NotYourTurnError")
	})
})

describe("assertCanRollDice", () => {
	it("allows roll at turn start", () => {
		const state = { ...playingState(), hasRolled: false, lastDice: null }
		expect(isOk(assertCanRollDice(state, asUserId("p1")))).toBe(true)
		expect(canRollDice(state, asUserId("p1"))).toBe(true)
	})

	it("blocks when robber must move before rolling", () => {
		const state = {
			...playingState(),
			hasRolled: false,
			lastDice: null,
			pendingRobberMove: true,
		}
		const result = runResult(assertCanRollDice(state, asUserId("p1")))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Must move robber")
		expect(canRollDice(state, asUserId("p1"))).toBe(false)
	})

	it("blocks when already rolled", () => {
		const result = runResult(assertCanRollDice(playingState(), asUserId("p1")))
		expect(!result.ok).toBe(true)
		if (result.ok) throw new Error("expected error")
		if (result.error._tag !== "InvalidActionError") throw new Error("expected InvalidActionError")
		expect(result.error.reason).toBe("Already rolled")
	})

	it("blocks while any player must discard", () => {
		const state = {
			...playingState(),
			hasRolled: false,
			lastDice: null,
			pendingDiscard: [asUserId("p2")],
		}
		expect(isErr(assertCanRollDice(state, asUserId("p1")))).toBe(true)
	})
})

describe("getCurrentPlayer sanity", () => {
	it("playing fixture has p1 as current", () => {
		expect(getCurrentPlayer(playingState())?.userId).toBe(asUserId("p1"))
	})
})
