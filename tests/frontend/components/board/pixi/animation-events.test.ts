import { describe, expect, it } from "bun:test"
import {
	animationEventsFromLogDiff,
	hexGrantsForPlayerProduction,
	turnChangedEvent,
} from "@/frontend/components/board/pixi/animation-events"
import { toPublicState } from "@/shared/game/core/state-types"
import { testBoard, testGameState } from "../../../../helpers/board-fixture"

describe("animation-events", () => {
	it("builds dice and production events from new log entries", () => {
		const board = testBoard(12)
		const state = testGameState(3)
		const playerId = state.players[0]!.userId
		const publicState = toPublicState({
			...state,
			phase: "playing",
			board,
			actionLog: [
				{ kind: "rolled", userId: playerId, dice: [2, 3] },
				{
					kind: "got_resources",
					userId: playerId,
					resources: { lumber: 1 },
					source: "dice",
				},
			],
			lastDice: [2, 3],
		})

		const events = animationEventsFromLogDiff(
			[],
			publicState.actionLog,
			publicState,
			board.robberHexId,
		)
		expect(events.some(e => e.type === "diceRolled")).toBe(true)
		expect(events.some(e => e.type === "resourcesProduced")).toBe(true)
	})

	it("emits trade and robber animations", () => {
		const board = testBoard(3)
		const state = testGameState(2)
		const a = state.players[0]!.userId
		const b = state.players[1]!.userId
		const publicState = toPublicState({
			...state,
			phase: "playing",
			board,
			actionLog: [
				{
					kind: "accepted_trade",
					fromUserId: a,
					toUserId: b,
					gave: { lumber: 1 },
					took: { brick: 1 },
					offerAny: false,
					requestAny: false,
				},
				{ kind: "moved_robber", userId: a, hexId: 5 },
				{
					kind: "stole",
					source: "robber",
					thiefId: a,
					victimId: b,
					resource: "ore",
				},
			],
		})

		const events = animationEventsFromLogDiff([], publicState.actionLog, publicState, 0)
		expect(events.find(e => e.type === "tradeCompleted")).toMatchObject({
			fromPlayerId: a,
			toPlayerId: b,
		})
		expect(events.find(e => e.type === "robberMoved")).toMatchObject({ hexId: 5, fromHexId: 0 })
		expect(events.find(e => e.type === "resourceStolen")).toMatchObject({ thiefId: a, victimId: b })
	})

	it("returns turn changed only when player changes", () => {
		expect(turnChangedEvent("a", "a")).toBeNull()
		expect(turnChangedEvent("a", "b")).toEqual({ type: "turnChanged", playerId: "b" })
	})

	it("allocates hex grants for dice production", () => {
		const board = testBoard(55)
		const state = testGameState(2)
		const playerId = state.players[0]!.userId
		const producingHex = board.hexes.findIndex(
			(h, id) => h.number === 8 && id !== board.robberHexId && h.terrain !== "desert",
		)
		expect(producingHex).toBeGreaterThanOrEqual(0)
		const intersectionId = 0
		const withBuilding = {
			...state,
			board,
			buildings: [{ intersectionId, playerId, kind: "settlement" as const }],
		}
		const grants = hexGrantsForPlayerProduction(board, toPublicState(withBuilding), 8, playerId, {
			lumber: 1,
			brick: 0,
			wool: 0,
			grain: 0,
			ore: 0,
		})
		expect(Array.isArray(grants)).toBe(true)
	})
})
