import type { GameState } from "@/game/state/types"
import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { applyAction } from "@/game/state/apply-action"
import { setupOrder } from "@/game/state/setup-actions"
import { createInitialGameState, getCurrentPlayer } from "@/game/state/types"
import { INTERSECTION_COUNT, INTERSECTION_EDGES } from "@/game/topology/hexes"
import { addResources, emptyHand } from "@/game/types"

function twoPlayerGame(): GameState {
	const base = createInitialGameState("room1", "Test", "p1", "P1", roomSettingsSchema.parse({}))
	const withP2 = {
		...base,
		players: [
			...base.players.map(p => ({ ...p, ready: true })),
			{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		],
	}
	const started = applyAction(withP2, { type: "start_game" }, "p1")
	if (!Result.isOk(started)) throw started.error
	return started.value
}

function currentPlayerId(state: GameState): string {
	const idx = setupOrder(state)[state.setupStep]
	return state.playerStates[idx!]!.userId
}

function tryPlaceSettlement(state: GameState, intersectionId: number) {
	const pid = currentPlayerId(state)
	return applyAction(state, { type: "setup_build_settlement", intersectionId }, pid)
}

function tryPlaceRoad(state: GameState, edgeId: number) {
	const pid = currentPlayerId(state)
	return applyAction(state, { type: "setup_build_road", edgeId }, pid)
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
				if (Result.isOk(res)) {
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
			if (Result.isOk(res)) {
				s = res.value
				placed = true
				break
			}
		}
		if (!placed) throw new Error("could not build settlement at step " + step)
	}
	return s
}

describe("trade wildcard quantity exploits", () => {
	function playingReady(): GameState {
		const state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		return {
			...state,
			hasRolled: true,
			playerStates: state.playerStates.map(p =>
				p.userId === current
					? { ...p, hand: addResources(emptyHand(), { wool: 1, grain: 1 }) }
					: {
							...p,
							hand: addResources(emptyHand(), { brick: 3, lumber: 3 }),
						},
			),
		}
	}

	it("requestAny confirm cannot take more cards than the offer gives", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const other = state.players.find(p => p.userId !== current)!.userId

		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), wool: 1 },
				request: emptyHand(),
				requestAny: true,
			},
			current,
		)
		expect(Result.isOk(offered)).toBe(true)
		if (!Result.isOk(offered)) return
		state = offered.value
		const offerId = state.activeTradeOffers[0]!.id

		const accepted = applyAction(state, { type: "accept_trade", offerId }, other)
		expect(Result.isOk(accepted)).toBe(true)
		if (!Result.isOk(accepted)) return
		state = accepted.value

		const stolen = applyAction(
			state,
			{
				type: "confirm_trade",
				offerId,
				withPlayerId: other,
				take: { ...emptyHand(), brick: 3 },
			},
			current,
		)
		expect(Result.isError(stolen)).toBe(true)
	})

	it("offerAny accept cannot give more cards than the offerer requests", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const other = state.players.find(p => p.userId !== current)!.userId

		state = {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === current) return { ...p, hand: addResources(emptyHand(), { grain: 1 }) }
				if (p.userId === other) return { ...p, hand: addResources(emptyHand(), { brick: 3 }) }
				return p
			}),
		}

		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: emptyHand(),
				request: { ...emptyHand(), grain: 1 },
				offerAny: true,
			},
			current,
		)
		expect(Result.isOk(offered)).toBe(true)
		if (!Result.isOk(offered)) return
		state = offered.value
		const offerId = state.activeTradeOffers[0]!.id

		const greedy = applyAction(
			state,
			{
				type: "accept_trade",
				offerId,
				give: { ...emptyHand(), brick: 3 },
			},
			other,
		)
		expect(Result.isError(greedy)).toBe(true)
	})
})
