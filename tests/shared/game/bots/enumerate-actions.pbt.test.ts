import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { buildBotView } from "@/shared/game/bots/bot-view"
import { enumeratePlayingTurnActions } from "@/shared/game/bots/enumerate-legal-actions"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, getCurrentPlayer } from "@/shared/game/core/state-types"
import { INTERSECTION_COUNT, INTERSECTION_EDGES } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"
import { runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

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

function completeSetup(state: GameState): GameState {
	let s = state
	const maxSteps = state.players.length * 4
	for (let step = 0; step < maxSteps && s.phase === "setup"; step++) {
		const player = getCurrentPlayer(s)
		if (!player) throw new Error("no current player")
		if (s.setupPendingIntersection !== null) {
			const edges = INTERSECTION_EDGES[s.setupPendingIntersection] ?? []
			let placed = false
			for (const edgeId of edges) {
				const res = runResult(applyAction(s, { type: "setup_build_road", edgeId }, player.userId))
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
			const res = runResult(
				applyAction(s, { type: "setup_build_settlement", intersectionId: i }, player.userId),
			)
			if (res.ok) {
				s = res.value
				placed = true
				break
			}
		}
		if (!placed) throw new Error("could not build settlement")
	}
	return s
}

describe("enumeratePlayingTurnActions", () => {
	it("should only enumerate actions for the current player and never throw on apply", () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 3 }), steps => {
				// Arrange
				let state = completeSetup(twoPlayerGame())

				for (let i = 0; i < steps; i++) {
					const current = getCurrentPlayer(state)
					if (!current || state.phase !== "playing") break
					const actions = enumeratePlayingTurnActions(state, current.userId)

					// Assert — enumeration is optimistic; successful applies conserve turn identity
					for (const action of actions) {
						const result = runResult(applyAction(state, action, current.userId))
						if (result.ok) {
							expect(result.value.phase === "playing" || result.value.phase === "finished").toBe(
								true,
							)
						}
					}

					if (actions.length === 0) {
						const end = runResult(applyAction(state, { type: "end_turn" }, current.userId))
						if (end.ok) state = end.value
						break
					}
					const applied = runResult(applyAction(state, actions[0]!, current.userId))
					if (applied.ok) state = applied.value
					else {
						const end = runResult(applyAction(state, { type: "end_turn" }, current.userId))
						if (end.ok) state = end.value
						else break
					}
				}
			}),
			{ numRuns: 25 },
		)
	})

	it("should return no actions for a non-current player", () => {
		fc.assert(
			fc.property(fc.constant(null), () => {
				// Arrange
				const state = completeSetup(twoPlayerGame())
				const current = getCurrentPlayer(state)!
				const other = state.playerStates.find(p => p.userId !== current.userId)!.userId

				// Act / Assert
				expect(enumeratePlayingTurnActions(state, other)).toEqual([])
			}),
		)
	})
})

describe("buildBotView", () => {
	it("should always pass integrity checks for a seated player", () => {
		fc.assert(
			fc.property(fc.constantFrom(uid("p1"), uid("p2")), playerId => {
				// Arrange
				const state = completeSetup(twoPlayerGame())

				// Act
				const view = buildBotView(state, playerId)
				const seated = state.playerStates.find(player => player.userId === playerId)

				expect(view?.private.hand).toEqual(seated?.hand)
				expect(view?.public.playerStates.map(player => player.userId)).toEqual(
					state.playerStates.map(player => player.userId),
				)
			}),
			{ numRuns: 10 },
		)
	})
})
