import { describe, expect, it } from "bun:test"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import {
	createInitialGameStateForTest,
	initPlayerStates,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"

describe("projection isolation", () => {
	it("opponent public state never contains another player's hand resources", () => {
		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const players = [
			{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
			{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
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

		const p1Private = toPlayerPrivateState(state, "p1")
		const p2View = toPublicState(state, "p2")

		expect(p1Private?.hand.lumber).toBe(3)
		const serialized = JSON.stringify(p2View)
		expect(serialized).not.toContain('"lumber":3')
		expect(p2View.playerStates.find(p => p.userId === "p1")?.resourceCount).toBe(6)
	})

	it("per-viewer public snapshots differ when hidden VP applies", () => {
		const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
		const state = {
			...base,
			phase: "playing" as const,
			players: [
				{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
				{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
			],
			playerStates: initPlayerStates({
				...base,
				players: [
					{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
					{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
				],
			}).map((p, i) => (i === 0 ? { ...p, victoryPointCards: 1 } : p)),
			buildings: [
				{ intersectionId: 0, playerId: "p1", kind: "settlement" as const },
				{ intersectionId: 1, playerId: "p1", kind: "settlement" as const },
				{ intersectionId: 2, playerId: "p1", kind: "settlement" as const },
				{ intersectionId: 3, playerId: "p1", kind: "settlement" as const },
			],
		}

		const ownerView = toPublicState(state, "p1").playerStates.find(p => p.userId === "p1")
		const otherView = toPublicState(state, "p2").playerStates.find(p => p.userId === "p1")

		expect(ownerView?.trueVictoryPoints).toBe(5)
		expect(otherView?.trueVictoryPoints).toBeUndefined()
	})
})
