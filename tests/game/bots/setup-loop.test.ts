import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { describe, expect, it } from "vitest"
import { pickNextBotAction } from "@/game/bots/choose-action"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { applyAction, createInitialGameState } from "@/game/state/apply-action"
import { INTERSECTION_COUNT, INTERSECTION_EDGES } from "@/game/topology/hexes"

const settings = roomSettingsSchema.parse({})

function fourPlayerHostAndBots(): GameState {
	let state = createInitialGameState("r1", "Room", "host", "Host", settings)
	for (let i = 0; i < 3; i++) {
		const added = applyAction(state, { type: "add_bot" }, "host")
		expect(Result.isOk(added)).toBe(true)
		if (Result.isError(added)) throw added.error
		state = added.value
	}
	state = {
		...state,
		players: state.players.map(p => (p.userId === "host" ? { ...p, ready: true } : p)),
	}
	const started = applyAction(state, { type: "start_game" }, "host")
	expect(Result.isOk(started)).toBe(true)
	if (Result.isError(started)) throw started.error
	return started.value
}

function setupOrder(state: GameState): number[] {
	const n = state.players.length
	const round1 =
		state.setupTurnOrder.length === n
			? state.setupTurnOrder
			: Array.from({ length: n }, (_, i) => i)
	return state.setupRound === 1 ? round1 : [...round1].reverse()
}

function currentSetupUserId(state: GameState): string {
	const idx = setupOrder(state)[state.setupStep] ?? 0
	return state.playerStates[idx]!.userId
}

function runBotTurns(state: GameState, maxSteps = 80): GameState {
	let s = state
	for (let i = 0; i < maxSteps; i++) {
		const decision = pickNextBotAction(s)
		if (!decision) break
		const result = applyAction(s, decision.action, decision.playerId)
		if (Result.isError(result)) {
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
					const road = applyAction(state, { type: "setup_build_road", edgeId }, currentId)
					if (Result.isOk(road)) {
						state = road.value
						break
					}
				}
			} else {
				for (let i = 0; i < INTERSECTION_COUNT; i++) {
					const settlement = applyAction(
						state,
						{ type: "setup_build_settlement", intersectionId: i },
						currentId,
					)
					if (Result.isOk(settlement)) {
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
				expect(pickNextBotAction(afterHuman)).not.toBeNull()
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
					const road = applyAction(state, { type: "setup_build_road", edgeId }, currentId)
					if (Result.isOk(road)) {
						state = road.value
						placed = true
						break
					}
				}
				expect(placed).toBe(true)
			} else {
				let placed = false
				for (let i = 0; i < INTERSECTION_COUNT; i++) {
					const settlement = applyAction(
						state,
						{ type: "setup_build_settlement", intersectionId: i },
						currentId,
					)
					if (Result.isOk(settlement)) {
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
