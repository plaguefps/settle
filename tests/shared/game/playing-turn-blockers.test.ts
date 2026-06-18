import { describe, expect, it } from "bun:test"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, toPublicState } from "@/shared/game/core/state-types"
import {
	canCompleteTurnFromPublic,
	canPlayKnightDevCardFromPublic,
	canPlayingTurnBaseFromPublic,
	canPlayingTurnFromPublic,
	canPostRollActionFromPublic,
	canRollDiceFromPublic,
	hasTurnBlockingPendingFromPublic,
} from "@/shared/game/playing-turn-blockers"
import { emptyHand, initialProductionStock } from "@/shared/game/types"
import { asUserId } from "../../helpers/test-ids"

function makePlayerState(userId: ReturnType<typeof asUserId>, displayName: string, color: string) {
	return {
		userId,
		displayName,
		color,
		hand: emptyHand(),
		devCards: [],
		knightsPlayed: 0,
		freeRoads: 0,
		victoryPointCards: 0,
		productionStock: initialProductionStock(),
	}
}

function publicPlayingState(pendingDiscard: ReturnType<typeof asUserId>[] = []) {
	const base = createInitialGameStateForTest("r1", "Room", "p1", "P1", defaultRoomSettings())
	const state = {
		...base,
		phase: "playing" as const,
		players: [
			...base.players,
			{ userId: asUserId("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		],
		playerStates: [
			makePlayerState(asUserId("p1"), "P1", "#e74c3c"),
			makePlayerState(asUserId("p2"), "P2", "#3498db"),
		],
		currentPlayerIndex: 0,
		hasRolled: true,
		lastDice: [3, 4] as [number, number],
		pendingDiscard,
	}
	return toPublicState(state)
}

describe("playing-turn-blockers", () => {
	it("blocks post-roll actions while an opponent must discard", () => {
		const publicState = publicPlayingState([asUserId("p2")])
		expect(canPostRollActionFromPublic(publicState, asUserId("p1"))).toBe(false)
		expect(canCompleteTurnFromPublic(publicState, asUserId("p1"))).toBe(false)
		expect(canPlayingTurnFromPublic(publicState, asUserId("p1"))).toBe(false)
	})

	it("blocks knight play while an opponent must discard", () => {
		const publicState = publicPlayingState([asUserId("p2")])
		expect(canPlayKnightDevCardFromPublic(publicState, asUserId("p1"))).toBe(false)
		expect(canPlayingTurnBaseFromPublic(publicState, asUserId("p1"))).toBe(false)
	})

	it("allows knight play during pending robber for the active player", () => {
		const publicState = { ...publicPlayingState(), pendingRobberMove: true }
		expect(canPlayKnightDevCardFromPublic(publicState, asUserId("p1"))).toBe(true)
		expect(canPlayingTurnFromPublic(publicState, asUserId("p1"))).toBe(false)
	})

	it("allows post-roll actions when discard phase is clear", () => {
		const publicState = publicPlayingState()
		expect(canPostRollActionFromPublic(publicState, asUserId("p1"))).toBe(true)
	})

	it("hasTurnBlockingPendingFromPublic is true for pending discard or robber", () => {
		expect(hasTurnBlockingPendingFromPublic(publicPlayingState([asUserId("p2")]))).toBe(true)
		expect(
			hasTurnBlockingPendingFromPublic({ ...publicPlayingState(), pendingRobberMove: true }),
		).toBe(true)
		expect(hasTurnBlockingPendingFromPublic(publicPlayingState())).toBe(false)
	})

	it("blocks roll dice while robber must move before rolling", () => {
		const publicState = {
			...publicPlayingState(),
			hasRolled: false,
			lastDice: null,
			pendingRobberMove: true,
		}
		expect(canRollDiceFromPublic(publicState, asUserId("p1"))).toBe(false)
	})

	it("allows roll dice at turn start when robber is not pending", () => {
		const publicState = {
			...publicPlayingState(),
			hasRolled: false,
			lastDice: null,
			pendingRobberMove: false,
		}
		expect(canRollDiceFromPublic(publicState, asUserId("p1"))).toBe(true)
	})
})
