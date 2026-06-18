import { describe, expect, it } from "bun:test"
import { clearedMatchFields, withClearedMatchState } from "@/shared/game/core/match-baseline"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { asPlayerId, asRoomId, asUserId } from "../../helpers/test-ids"

describe("match-baseline", () => {
	it("createInitialGameState uses the same cleared match fields", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const baseline = clearedMatchFields()

		for (const key of Object.keys(baseline) as Array<keyof typeof baseline>) {
			expect(state[key]).toEqual(baseline[key])
		}
	})

	it("withClearedMatchState resets active match fields while keeping room metadata", () => {
		const state = createInitialGameStateForTest(
			"room-1",
			"Test",
			"host",
			"Host",
			defaultRoomSettings(),
		)
		const playing = {
			...state,
			phase: "playing" as const,
			winnerId: asUserId("host"),
			roads: [{ edgeId: 0, playerId: asPlayerId("host") }],
			actionLog: [{ kind: "turn_separator" as const }],
		}

		const cleared = withClearedMatchState(playing)
		const baseline = clearedMatchFields()

		for (const key of Object.keys(baseline) as Array<keyof typeof baseline>) {
			expect(cleared[key]).toEqual(baseline[key])
		}

		expect(cleared.phase).toBe("playing")
		expect(cleared.roomId).toBe(asRoomId("room-1"))
		expect(cleared.players).toEqual(playing.players)
	})
})
