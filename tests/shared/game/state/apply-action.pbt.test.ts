import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { enumeratePlayingTurnActions } from "@/shared/game/bots/enumerate-legal-actions"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, getCurrentPlayer } from "@/shared/game/core/state-types"
import { INTERSECTION_COUNT, INTERSECTION_EDGES } from "@/shared/game/topology/hexes"
import { RESOURCES } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

function totalResources(state: GameState): number {
	const hands = state.playerStates.reduce(
		(sum, p) => sum + RESOURCES.reduce((s, r) => s + p.hand[r], 0),
		0,
	)
	const bank = RESOURCES.reduce((s, r) => s + state.bankStock[r], 0)
	return hands + bank
}

function twoPlayerGame(): GameState {
	const base = createInitialGameStateForTest("room1", "Test", "p1", "P1", defaultRoomSettings())
	const withP2 = {
		...base,
		players: [
			...base.players.map(p => ({ ...p, ready: true })),
			{ userId: uid("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		],
	}
	const started = runResult(applyAction(withP2, { type: "start_game" }, uid("p1")))
	if (!started.ok) throw started.error
	return started.value
}

function tryPlaceSettlement(state: GameState, intersectionId: number) {
	const player = getCurrentPlayer(state)
	if (!player) throw new Error("no current player")
	return runResult(
		applyAction(state, { type: "setup_build_settlement", intersectionId }, player.userId),
	)
}

function tryPlaceRoad(state: GameState, edgeId: number) {
	const player = getCurrentPlayer(state)
	if (!player) throw new Error("no current player")
	return runResult(applyAction(state, { type: "setup_build_road", edgeId }, player.userId))
}

function completeSetup(state: GameState): GameState {
	let s = state
	const maxSteps = state.players.length * 4
	for (let step = 0; step < maxSteps && s.phase === "setup"; step++) {
		if (s.setupPendingIntersection !== null) {
			const edges = INTERSECTION_EDGES[s.setupPendingIntersection] ?? []
			let placed = false
			for (const edgeId of edges) {
				const res = tryPlaceRoad(s, edgeId)
				if (res.ok) {
					s = res.value
					placed = true
					break
				}
			}
			if (!placed) throw new Error("could not build road")
			continue
		}
		let placed = false
		for (let i = 0; i < INTERSECTION_COUNT; i++) {
			const res = tryPlaceSettlement(s, i)
			if (res.ok) {
				s = res.value
				placed = true
				break
			}
		}
		if (!placed) throw new Error("could not build settlement at step " + step)
	}
	return s
}

function handsNonNegative(state: GameState): boolean {
	return state.playerStates.every(p => RESOURCES.every(r => p.hand[r] >= 0))
}

function bankNonNegative(state: GameState): boolean {
	return RESOURCES.every(r => state.bankStock[r] >= 0)
}

describe("applyAction", () => {
	it("should conserve total resources across hands and bank for successful playing actions", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 8 }), steps => {
				// Arrange
				let state = completeSetup(twoPlayerGame())
				expect(state.phase).toBe("playing")
				const initialTotal = totalResources(state)

				// Act — apply a short random walk of enumerated legal actions
				for (let i = 0; i < steps; i++) {
					const current = getCurrentPlayer(state)
					if (!current || state.phase !== "playing") break
					const actions = enumeratePlayingTurnActions(state, current.userId)
					if (actions.length === 0) {
						const end = runResult(applyAction(state, { type: "end_turn" }, current.userId))
						if (end.ok) state = end.value
						break
					}
					const action = actions[i % actions.length]!
					const result = runResult(applyAction(state, action, current.userId))
					if (!result.ok) continue
					state = result.value
				}

				// Assert
				expect(totalResources(state)).toBe(initialTotal)
				expect(handsNonNegative(state)).toBe(true)
				expect(bankNonNegative(state)).toBe(true)
			}),
			{ numRuns: 40 },
		)
	})

	it("should leave state unchanged when an invalid action fails", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: INTERSECTION_COUNT - 1 }), intersectionId => {
				// Arrange
				const state = completeSetup(twoPlayerGame())
				const snapshot = structuredClone(state)
				const current = getCurrentPlayer(state)
				if (!current) throw new Error("missing current player")

				// Act — build settlement without resources / connectivity typically fails
				const result = runResult(
					applyAction(state, { type: "build_settlement", intersectionId }, current.userId),
				)

				// Assert
				if (!result.ok) {
					expect(state).toEqual(snapshot)
				}
			}),
			{ numRuns: 30 },
		)
	})

	it("should never produce negative hands or bank stock after a successful action", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 5 }), steps => {
				// Arrange
				let state = completeSetup(twoPlayerGame())

				// Act
				for (let i = 0; i < steps; i++) {
					const current = getCurrentPlayer(state)
					if (!current || state.phase !== "playing") break
					const actions = [
						...enumeratePlayingTurnActions(state, current.userId),
						{ type: "end_turn" as const },
					]
					const action = actions[i % actions.length]!
					const result = runResult(applyAction(state, action, current.userId))
					if (!result.ok) continue
					state = result.value

					// Assert
					expect(handsNonNegative(state)).toBe(true)
					expect(bankNonNegative(state)).toBe(true)
					for (const p of state.playerStates) {
						expect(p.productionStock.roads).toBeGreaterThanOrEqual(0)
						expect(p.productionStock.settlements).toBeGreaterThanOrEqual(0)
						expect(p.productionStock.cities).toBeGreaterThanOrEqual(0)
					}
				}
			}),
			{ numRuns: 30 },
		)
	})

	it("should reject actions from a player who is not in the room", () => {
		fc.assert(
			fc.property(fc.integer(), _seed => {
				// Arrange
				const state = completeSetup(twoPlayerGame())
				const stranger = uid("stranger")

				// Act
				const result = runResult(applyAction(state, { type: "end_turn" }, stranger))

				// Assert
				expect(result.ok).toBe(false)
			}),
		)
	})
})

describe("applyAction setup conservation", () => {
	it("should conserve resources through setup completion", () => {
		fc.assert(
			fc.property(fc.constant(null), () => {
				// Arrange
				const started = twoPlayerGame()
				const before = totalResources(started)

				// Act
				const playing = completeSetup(started)

				// Assert
				expect(playing.phase).toBe("playing")
				expect(totalResources(playing)).toBe(before)
			}),
			{ numRuns: 5 },
		)
	})
})
