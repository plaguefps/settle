import type { GameState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import { pickNextBotAction } from "@/shared/game/bots/choose-action"
import { setupOrder } from "@/shared/game/building/setup-actions"
import { applyAction } from "@/shared/game/core/apply-action"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { INTERSECTION_COUNT, INTERSECTION_EDGES } from "@/shared/game/topology/hexes"
import { it } from "../../../alchemy-test"
import { runOk, runResult } from "../../../helpers/effect"
import { uid } from "../../../helpers/test-ids"

const settings = defaultRoomSettings()

function fourPlayerHostAndBots(): GameState {
	let state = createInitialGameStateForTest("r1", "Room", "host", "Host", settings)
	for (let i = 0; i < 3; i++) {
		const added = runResult(applyAction(state, { type: "add_bot" }, uid("host")))
		expect(added.ok).toBe(true)
		if (!added.ok) throw added.error
		state = added.value
	}
	state = {
		...state,
		players: state.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
	}
	const started = runResult(applyAction(state, { type: "start_game" }, uid("host")))
	expect(started.ok).toBe(true)
	if (!started.ok) throw started.error
	return started.value
}

function currentSetupUserId(state: GameState): ReturnType<typeof uid> {
	const idx = setupOrder(state)[state.setupStep] ?? 0
	return state.playerStates[idx]!.userId
}

function runBotTurns(state: GameState, maxSteps = 80): GameState {
	let s = state
	for (let i = 0; i < maxSteps; i++) {
		const decision = runOk(pickNextBotAction(s))
		if (!decision) break
		const result = runResult(applyAction(s, decision.action, decision.playerId))
		if (!result.ok) {
			throw new Error(
				`Bot action failed at step ${i}: ${decision.action.type} for ${decision.playerId}: ${JSON.stringify(result.error)}`,
			)
		}
		s = result.value
	}
	return s
}

describe("bot setup loop", () => {
	it("runs consecutive bot turns after a human setup action (like GameRoomDO.runBotTurns)", () => {
		let state = fourPlayerHostAndBots()
		// Advance until a human's turn, then let them place once.
		for (let guard = 0; guard < 20 && state.phase === "setup"; guard++) {
			state = runBotTurns(state)
			const currentId = currentSetupUserId(state)
			const current = state.players.find(p => p.userId === currentId)
			if (current?.isBot) continue
			if (state.setupPendingIntersection !== null) {
				const edges = INTERSECTION_EDGES[state.setupPendingIntersection] ?? []
				for (const edgeId of edges) {
					const road = runResult(
						applyAction(state, { type: "setup_build_road", edgeId }, currentId),
					)
					if (road.ok) {
						state = road.value
						break
					}
				}
			} else {
				for (let i = 0; i < INTERSECTION_COUNT; i++) {
					const settlement = runResult(
						applyAction(state, { type: "setup_build_settlement", intersectionId: i }, currentId),
					)
					if (settlement.ok) {
						state = settlement.value
						break
					}
				}
			}
			// Human just finished; now run bot loop like the server does.
			const afterHuman = runBotTurns(state, 64)
			const nextId = currentSetupUserId(afterHuman)
			const next = afterHuman.players.find(p => p.userId === nextId)
			if (next?.isBot) {
				expect(runOk(pickNextBotAction(afterHuman))).not.toBeNull()
			}
			return
		}
	})

	it("completes setup for 1 human + 3 bots when host places between bot turns", () => {
		let state = fourPlayerHostAndBots()

		for (let round = 0; round < 32 && state.phase === "setup"; round++) {
			state = runBotTurns(state)

			if (state.phase !== "setup") break

			const currentId = currentSetupUserId(state)
			const current = state.players.find(p => p.userId === currentId)
			if (current?.isBot) continue

			if (state.setupPendingIntersection !== null) {
				const edges = INTERSECTION_EDGES[state.setupPendingIntersection] ?? []
				let placed = false
				for (const edgeId of edges) {
					const road = runResult(
						applyAction(state, { type: "setup_build_road", edgeId }, currentId),
					)
					if (road.ok) {
						state = road.value
						placed = true
						break
					}
				}
				expect(placed).toBe(true)
			} else {
				let placed = false
				for (let i = 0; i < INTERSECTION_COUNT; i++) {
					const settlement = runResult(
						applyAction(state, { type: "setup_build_settlement", intersectionId: i }, currentId),
					)
					if (settlement.ok) {
						state = settlement.value
						placed = true
						break
					}
				}
				expect(placed).toBe(true)
			}
		}

		state = runBotTurns(state)
		expect(state.phase).toBe("playing")
	})
})
