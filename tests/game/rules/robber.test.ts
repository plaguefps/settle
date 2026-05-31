import { describe, expect, it } from "bun:test"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { listStealTargetsOnHex } from "@/game/rules/robber"
import { intersectionsForHex } from "@/game/rules/validators"
import { createInitialGameStateForTest, initPlayerStates, toPublicState } from "@/game/state/types"
import { emptyHand } from "@/game/types"

function publicStateWithBuildings(
	buildings: { intersectionId: number; playerId: string; kind: "settlement" | "city" }[],
	hands: Record<
		string,
		{ lumber?: number; brick?: number; wool?: number; grain?: number; ore?: number }
	>,
) {
	const base = createInitialGameStateForTest(
		"r1",
		"Room",
		"p1",
		"Thief",
		roomSettingsSchema.parse({}),
	)
	const players = [
		{ userId: "p1", displayName: "Thief", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: "p2", displayName: "Victim", isHost: false, ready: true, color: "#3498db" },
		{ userId: "p3", displayName: "Broke", isHost: false, ready: true, color: "#2ecc71" },
	]
	const state = {
		...base,
		phase: "playing" as const,
		players,
		playerStates: initPlayerStates({ ...base, players }).map(p => ({
			...p,
			hand: { ...emptyHand(), ...(hands[p.userId] ?? {}) },
		})),
		currentPlayerIndex: 0,
		hasRolled: true,
		buildings,
	}
	return toPublicState(state, "p1")
}

describe("listStealTargetsOnHex", () => {
	it("returns opponents on the hex with at least one resource", () => {
		const hexId = 3
		const corners = intersectionsForHex(hexId)
		const publicState = publicStateWithBuildings(
			[
				{ intersectionId: corners[0]!, playerId: "p1", kind: "settlement" },
				{ intersectionId: corners[1]!, playerId: "p2", kind: "settlement" },
			],
			{ p2: { lumber: 2 } },
		)

		expect(listStealTargetsOnHex(publicState, hexId, "p1")).toEqual([
			{ userId: "p2", displayName: "Victim" },
		])
	})

	it("excludes the thief and opponents with zero cards", () => {
		const hexId = 5
		const corners = intersectionsForHex(hexId)
		const publicState = publicStateWithBuildings(
			[
				{ intersectionId: corners[0]!, playerId: "p1", kind: "settlement" },
				{ intersectionId: corners[1]!, playerId: "p2", kind: "settlement" },
				{ intersectionId: corners[2]!, playerId: "p3", kind: "city" },
			],
			{ p2: { lumber: 1 }, p3: {} },
		)

		expect(listStealTargetsOnHex(publicState, hexId, "p1")).toEqual([
			{ userId: "p2", displayName: "Victim" },
		])
	})

	it("falls back to userId when displayName is missing from players list", () => {
		const hexId = 0
		const corner = intersectionsForHex(hexId)[0]!
		const publicState = publicStateWithBuildings(
			[{ intersectionId: corner, playerId: "p2", kind: "settlement" }],
			{ p2: { ore: 1 } },
		)
		const orphan = {
			...publicState,
			players: publicState.players.filter(p => p.userId !== "p2"),
		}

		expect(listStealTargetsOnHex(orphan, hexId, "p1")).toEqual([
			{ userId: "p2", displayName: "p2" },
		])
	})

	it("returns empty when no eligible opponents occupy the hex", () => {
		const hexId = 7
		const publicState = publicStateWithBuildings([], {})
		expect(listStealTargetsOnHex(publicState, hexId, "p1")).toEqual([])
	})
})
