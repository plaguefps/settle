import { describe, expect } from "bun:test"
import { projectViewerActionLog, redactPublicActionLog } from "@/shared/game/core/game-log"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	createInitialGameStateForTest,
	initPlayerStates,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

describe("projection isolation", () => {
	it("opponent public state never contains another player's hand resources", () => {
		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const players = [
			{ userId: uid("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
			{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		]
		const state = {
			...base,
			phase: "playing" as const,
			players,
			playerStates: initPlayerStates({ ...base, players }).map(p =>
				p.userId === "p1"
					? {
							...p,
							hand: { brick: 1, grain: 2, lumber: 3, ore: 0, wool: 0 },
						}
					: p,
			),
		}

		const p1Private = toPlayerPrivateState(state, uid("p1"))
		const publicState = toPublicState(state)

		expect(p1Private?.hand.lumber).toBe(3)
		const serialized = JSON.stringify(publicState)
		expect(serialized).not.toContain('"lumber":3')
		expect(publicState.playerStates.find(p => p.userId === "p1")?.resourceCount).toBe(6)
	})

	it("public snapshot is identical regardless of which private overlay is requested", () => {
		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const state = {
			...base,
			phase: "playing" as const,
			players: [
				{ userId: uid("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
				{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
			],
			playerStates: initPlayerStates({
				...base,
				players: [
					{
						userId: uid("p1"),
						displayName: "P1",
						isHost: true,
						ready: true,
						color: "#e74c3c",
					},
					{
						userId: uid("p2"),
						displayName: "P2",
						isHost: false,
						ready: true,
						color: "#3498db",
					},
				],
			}).map((p, i) => (i === 0 ? { ...p, victoryPointCards: 1 } : p)),
			buildings: [
				{ intersectionId: 0, playerId: uid("p1"), kind: "settlement" as const },
				{ intersectionId: 1, playerId: uid("p1"), kind: "settlement" as const },
				{ intersectionId: 2, playerId: uid("p1"), kind: "settlement" as const },
				{ intersectionId: 3, playerId: uid("p1"), kind: "settlement" as const },
			],
		}

		expect(toPublicState(state)).toEqual(toPublicState(state))
		expect(toPublicState(state).playerStates.find(p => p.userId === "p1")).not.toHaveProperty(
			"trueVictoryPoints",
		)

		const ownerPrivate = toPlayerPrivateState(state, uid("p1"))
		expect(ownerPrivate?.totalVictoryPoints).toBe(5)
		expect(toPlayerPrivateState(state, uid("p2"))?.totalVictoryPoints).toBe(0)
	})

	it("private actionLog is the single viewer-specific display log", () => {
		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const players = [
			{ userId: uid("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
			{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		]
		const state = {
			...base,
			phase: "playing" as const,
			players,
			playerStates: initPlayerStates({ ...base, players }),
			actionLog: [
				{
					kind: "stole" as const,
					source: "robber" as const,
					thiefId: uid("p1"),
					victimId: uid("p2"),
					resource: "grain" as const,
				},
			],
		}

		const publicLog = redactPublicActionLog(state.actionLog)
		const thiefPrivate = toPlayerPrivateState(state, uid("p1"))

		expect(publicLog[0]?.kind).toBe("stole")
		if (publicLog[0]?.kind === "stole") expect(publicLog[0].resource).toBeUndefined()

		expect(thiefPrivate?.actionLog).toEqual(projectViewerActionLog(state.actionLog, uid("p1")))
		expect(toPlayerPrivateState(state, uid("p2"))?.actionLog).toEqual(
			projectViewerActionLog(state.actionLog, uid("p2")),
		)
		expect(projectViewerActionLog(state.actionLog, uid("p3"))).toEqual(publicLog)
	})
})
