import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { computeGameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import { generateBoard } from "@/shared/game/board/generate"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	createInitialGameStateForTest,
	initPlayerStates,
	toPublicState,
} from "@/shared/game/core/state-types"
import { RESOURCES, type Resource } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { resourceArb } from "../../../helpers/arbitraries"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

function publicPlayingState(): GamePublicState {
	const board = runResult(generateBoard(17))
	if (!board.ok) throw board.error
	const base = createInitialGameStateForTest("r", "R", "p1", "P1", defaultRoomSettings())
	const players = [
		{ userId: uid("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
	]
	const state = {
		...base,
		phase: "playing" as const,
		players,
		playerStates: initPlayerStates({ ...base, players }),
		board: board.value,
		buildings: [
			{ intersectionId: 0, playerId: uid("p1"), kind: "settlement" as const },
			{ intersectionId: 10, playerId: uid("p2"), kind: "city" as const },
		],
		roads: [
			{ edgeId: 0, playerId: uid("p1") },
			{ edgeId: 1, playerId: uid("p1") },
			{ edgeId: 2, playerId: uid("p2") },
		],
		currentPlayerIndex: 0,
		hasRolled: true,
		lastDice: [2, 2] as [number, number],
		pendingDiscard: [],
		pendingRobberMove: false,
	}
	return toPublicState(state)
}

const gotResourcesArb: fc.Arbitrary<GameLogEntry> = fc.record({
	kind: fc.constant("got_resources" as const),
	userId: fc.constantFrom(uid("p1"), uid("p2")),
	resources: fc.record({
		lumber: fc.nat({ max: 5 }),
		brick: fc.nat({ max: 5 }),
		wool: fc.nat({ max: 5 }),
		grain: fc.nat({ max: 5 }),
		ore: fc.nat({ max: 5 }),
	}),
	source: fc.constantFrom("dice" as const, "setup" as const, "year_of_plenty" as const),
})

describe("computeGameAnalytics", () => {
	it("should match building counts on the public board", () => {
		fc.assert(
			fc.property(fc.constant(null), () => {
				// Arrange
				const publicState = publicPlayingState()

				// Act
				const analytics = computeGameAnalytics({
					publicState,
					actionLog: [],
					viewerUserId: uid("p1"),
				})

				// Assert
				const p1 = analytics.overview.find(r => r.userId === uid("p1"))!
				const p2 = analytics.overview.find(r => r.userId === uid("p2"))!
				expect(p1.roadsBuilt).toBe(2)
				expect(p1.settlementsBuilt).toBe(1)
				expect(p1.citiesBuilt).toBe(0)
				expect(p2.roadsBuilt).toBe(1)
				expect(p2.settlementsBuilt).toBe(0)
				expect(p2.citiesBuilt).toBe(1)
			}),
		)
	})

	it("should sum produced resource buckets from got_resources log entries", () => {
		fc.assert(
			fc.property(fc.array(gotResourcesArb, { minLength: 0, maxLength: 20 }), entries => {
				// Arrange
				const publicState = publicPlayingState()
				const expected: Record<Resource, number> = {
					lumber: 0,
					brick: 0,
					wool: 0,
					grain: 0,
					ore: 0,
				}
				for (const entry of entries) {
					if (entry.kind !== "got_resources") continue
					for (const r of RESOURCES) {
						expected[r] += entry.resources[r] ?? 0
					}
				}

				// Act
				const analytics = computeGameAnalytics({
					publicState,
					actionLog: entries,
					viewerUserId: uid("p1"),
				})

				// Assert
				for (const bucket of analytics.resourcesProduced) {
					expect(bucket.count).toBe(expected[bucket.resource])
				}
				for (const r of RESOURCES) {
					const bucket = analytics.resourcesProduced.find(b => b.resource === r)
					expect(bucket?.count ?? 0).toBe(expected[r])
				}
			}),
		)
	})

	it("should keep overview rows aligned with public player seats", () => {
		fc.assert(
			fc.property(resourceArb, _r => {
				// Arrange
				const publicState = publicPlayingState()

				// Act
				const analytics = computeGameAnalytics({
					publicState,
					actionLog: [],
					viewerUserId: uid("p2"),
				})

				// Assert
				expect(analytics.overview.map(r => r.userId)).toEqual(
					publicState.playerStates.map(p => p.userId),
				)
			}),
		)
	})
})
