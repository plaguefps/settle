import { describe, expect, it } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { intersectionsForHex } from "@/shared/game/building/validators"
import { applyAction } from "@/shared/game/core/apply-action"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { initPlayerStates } from "@/shared/game/core/state-types"
import {
	autoTurnAction,
	canAutoEndTurn,
	beginDiscardPhase,
	DICE_ROLL_TIMER_MS,
	DISCARD_TIMER_MS,
	diceRollWeight,
	extendActionTimer,
	getTurnTimerDeadline,
	getTurnTimerKind,
	pickAutoRobberHex,
	pickAutoDiscardCards,
	pickNextBalancedDiscardResource,
	resumeActionTimerAfterDiscard,
	scoreRobberHexImpact,
	syncTurnPhaseTimer,
	TURN_ACTION_BONUS_MS,
	TURN_DEV_CARD_BONUS_MS,
	turnActionTimerMs,
	withActionTimer,
	withRollTimer,
} from "@/shared/game/turn-timer"
import { emptyHand } from "@/shared/game/types"
import { runResult } from "../../helpers/effect"
import { asDevCardId, asPlayerId, asTradeOfferId, asUserId } from "../../helpers/test-ids"

function openOfferFrom(playerId: ReturnType<typeof asUserId>) {
	return {
		id: asTradeOfferId("offer-1"),
		fromId: playerId,
		toId: null,
		offer: { ...emptyHand(), lumber: 1 },
		request: { ...emptyHand(), brick: 1 },
		offerAny: false,
		requestAny: false,
		acceptorGiveByPlayerId: {},
		acceptedPlayerIds: [] as ReturnType<typeof asUserId>[],
		createdAt: Date.now(),
		expiresAt: Date.now() + 10_000,
		declinedBy: [] as ReturnType<typeof asUserId>[],
	}
}

function minimalPlayingState() {
	const base = createInitialGameStateForTest("r1", "Room", "p1", "Host", {
		victoryPoints: 10,
		turnTimerSeconds: 60,
	})
	return {
		...base,
		phase: "playing" as const,
		playerStates: initPlayerStates({
			...base,
			players: [
				{ userId: asUserId("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
				{ userId: asUserId("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
			],
		}),
		currentPlayerIndex: 0,
		hasRolled: false,
	}
}

describe("turn timer helpers", () => {
	it("uses lobby turnTimerSeconds for the action-phase deadline", () => {
		const now = 5_000_000
		const base = createInitialGameStateForTest("r1", "Room", "p1", "Host", {
			victoryPoints: 10,
			turnTimerSeconds: 90,
		})
		const playing = {
			...base,
			phase: "playing" as const,
			playerStates: initPlayerStates({
				...base,
				players: [
					{
						userId: asUserId("p1"),
						displayName: "P1",
						isHost: true,
						ready: true,
						color: "#e74c3c",
					},
				],
			}),
			currentPlayerIndex: 0,
			hasRolled: false,
		}
		const state = withActionTimer(playing, now)
		expect(turnActionTimerMs(state)).toBe(90_000)
		expect(state.turnActionDeadlineMs).toBe(now + 90_000)
	})

	it("starts roll timer at turn begin", () => {
		const now = 1_000_000
		const state = withRollTimer(minimalPlayingState(), now)
		expect(state.turnRollDeadlineMs).toBe(now + DICE_ROLL_TIMER_MS)
		expect(state.turnActionDeadlineMs).toBeNull()
		expect(getTurnTimerKind(state)).toBe("roll")
		expect(getTurnTimerDeadline(state)).toBe(now + DICE_ROLL_TIMER_MS)
	})

	it("uses a separate discard timer and freezes the action timer after a 7", () => {
		const now = 2_000_000
		let state = withActionTimer(minimalPlayingState(), now)
		state = {
			...state,
			hasRolled: true,
			pendingDiscard: [asUserId("p2")],
			pendingRobberMove: true,
		}
		state = beginDiscardPhase(state, now)

		expect(getTurnTimerKind(state)).toBe("discard")
		expect(getTurnTimerDeadline(state)).toBe(now + DISCARD_TIMER_MS)
		expect(state.turnActionDeadlineMs).toBeNull()
		expect(state.turnActionFrozenRemainingMs).toBe(turnActionTimerMs(state))
	})

	it("resumes the action timer after all discards complete", () => {
		const now = 3_000_000
		const frozenMs = 45_000
		let state = beginDiscardPhase(
			{
				...minimalPlayingState(),
				hasRolled: true,
				pendingDiscard: [asUserId("p2")],
				turnActionDeadlineMs: now + frozenMs,
			},
			now,
		)
		state = {
			...state,
			pendingDiscard: [],
		}
		const resumed = resumeActionTimerAfterDiscard(state, now + 5_000)
		expect(resumed.turnDiscardDeadlineMs).toBeNull()
		expect(resumed.turnActionFrozenRemainingMs).toBeNull()
		expect(resumed.turnActionDeadlineMs).toBe(now + 5_000 + frozenMs)
	})

	it("auto-discards half the hand when discard is pending", () => {
		const state = {
			...minimalPlayingState(),
			hasRolled: true,
			pendingDiscard: [asUserId("p2")],
			playerStates: minimalPlayingState().playerStates.map(p =>
				p.userId === "p2" ? { ...p, hand: { lumber: 2, brick: 2, wool: 2, grain: 2, ore: 0 } } : p,
			),
		}
		const cards = pickAutoDiscardCards(state, asUserId("p2"))
		expect(cards).toEqual({ lumber: 1, brick: 1, wool: 1, grain: 1, ore: 0 })

		const action = autoTurnAction(state)
		expect(action).toEqual({
			type: "discard",
			playerId: asUserId("p2"),
			cards: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 0 },
		})
	})

	it("trims the largest resource stack before discarding from smaller stacks", () => {
		const state = {
			...minimalPlayingState(),
			hasRolled: true,
			pendingDiscard: [asUserId("p2")],
			playerStates: minimalPlayingState().playerStates.map(p =>
				p.userId === "p2" ? { ...p, hand: { lumber: 6, brick: 1, wool: 1, grain: 0, ore: 0 } } : p,
			),
		}
		expect(pickAutoDiscardCards(state, asUserId("p2"))).toEqual({
			lumber: 4,
			brick: 0,
			wool: 0,
			grain: 0,
			ore: 0,
		})
	})

	it("alternates equal stacks in RESOURCES order after trimming the largest", () => {
		const state = {
			...minimalPlayingState(),
			hasRolled: true,
			pendingDiscard: [asUserId("p2")],
			playerStates: minimalPlayingState().playerStates.map(p =>
				p.userId === "p2" ? { ...p, hand: { lumber: 4, brick: 4, wool: 0, grain: 0, ore: 0 } } : p,
			),
		}
		expect(pickAutoDiscardCards(state, asUserId("p2"))).toEqual({
			lumber: 2,
			brick: 2,
			wool: 0,
			grain: 0,
			ore: 0,
		})
	})

	it("breaks ties on equal stacks using RESOURCES order", () => {
		expect(
			pickNextBalancedDiscardResource({
				lumber: 3,
				brick: 3,
				wool: 2,
				grain: 0,
				ore: 0,
			}),
		).toBe("lumber")
		expect(
			pickNextBalancedDiscardResource({
				lumber: 2,
				brick: 3,
				wool: 3,
				grain: 0,
				ore: 0,
			}),
		).toBe("brick")
	})

	it("extends action timer by bonus amount", () => {
		const now = 3_000_000
		const base = minimalPlayingState()
		const actionMs = turnActionTimerMs(base)
		const state = {
			...base,
			hasRolled: true,
			turnActionDeadlineMs: now + actionMs,
		}
		const extended = extendActionTimer(state, TURN_ACTION_BONUS_MS)
		expect(extended.turnActionDeadlineMs).toBe(now + actionMs + TURN_ACTION_BONUS_MS)
	})

	it("weights dice numbers by roll probability", () => {
		expect(diceRollWeight(6)).toBe(5)
		expect(diceRollWeight(8)).toBe(5)
		expect(diceRollWeight(12)).toBe(1)
		expect(diceRollWeight(null)).toBe(0)
	})

	it("picks highest-impact hex by roll odds and opponent occupancy", () => {
		const boardResult = runResult(generateBoard(42))
		expect(boardResult.ok).toBe(true)
		if (!boardResult.ok) return

		const hex6 = 6
		const hex8 = 8
		const robberHex = 12
		const board = {
			...boardResult.value,
			hexes: boardResult.value.hexes.map((hex, hexId) => ({
				...hex,
				number: hexId === robberHex ? null : hexId === hex6 ? 6 : hexId === hex8 ? 8 : null,
			})),
			robberHexId: robberHex,
		}

		const corner6 = intersectionsForHex(hex6)[0]!
		const corners8 = intersectionsForHex(hex8)
		const corner8a = corners8[0]!
		const corner8b = corners8[1]!

		const state = {
			...minimalPlayingState(),
			board,
			buildings: [
				{ intersectionId: corner6, playerId: asPlayerId("p2"), kind: "settlement" as const },
				{ intersectionId: corner8a, playerId: asPlayerId("p2"), kind: "settlement" as const },
				{ intersectionId: corner8b, playerId: asPlayerId("p2"), kind: "city" as const },
			],
			pendingRobberMove: true,
			hasRolled: true,
		}

		expect(scoreRobberHexImpact(state, hex6, asUserId("p1"))).toBe(5 * 1 * 1)
		expect(scoreRobberHexImpact(state, hex8, asUserId("p1"))).toBe(5 * 1 * 3)
		expect(pickAutoRobberHex(state)).toBe(hex8)
	})

	it("auto action rolls when dice not rolled", () => {
		const state = withRollTimer(minimalPlayingState())
		expect(autoTurnAction(state)).toEqual({ type: "roll_dice" })
	})

	it("auto-moves robber before rolling when knight was played pre-roll", () => {
		const boardResult = runResult(generateBoard(42))
		expect(boardResult.ok).toBe(true)
		if (!boardResult.ok) return
		const board = boardResult.value

		const state = {
			...withRollTimer(minimalPlayingState()),
			board,
			hasRolled: false,
			pendingRobberMove: true,
			pendingDiscard: [],
		}
		const action = autoTurnAction(state)
		expect(action?.type).toBe("move_robber")
	})

	it("shows action timer while robber must move before rolling", () => {
		const now = 4_000_000
		const state = syncTurnPhaseTimer(
			{
				...minimalPlayingState(),
				pendingRobberMove: true,
			},
			now,
		)
		expect(getTurnTimerKind(state)).toBe("action")
		expect(state.turnRollDeadlineMs).toBeNull()
		expect(state.turnActionDeadlineMs).toBe(now + turnActionTimerMs(state))
	})

	it("restores roll timer after pre-roll robber is resolved", () => {
		const now = 5_000_000
		const state = syncTurnPhaseTimer(
			{
				...minimalPlayingState(),
				pendingRobberMove: false,
				turnActionDeadlineMs: now + turnActionTimerMs(minimalPlayingState()),
			},
			now,
		)
		expect(getTurnTimerKind(state)).toBe("roll")
		expect(state.turnActionDeadlineMs).toBeNull()
		expect(state.turnRollDeadlineMs).toBe(now + DICE_ROLL_TIMER_MS)
	})

	it("does not auto-end turn for a bot with an open outgoing offer", () => {
		const state = {
			...withActionTimer(
				{
					...minimalPlayingState(),
					hasRolled: true,
					players: [
						{
							userId: asUserId("bot:1"),
							displayName: "Bot",
							isHost: true,
							ready: true,
							color: "#e74c3c",
							isBot: true,
						},
						{
							userId: asUserId("p2"),
							displayName: "P2",
							isHost: false,
							ready: true,
							color: "#3498db",
						},
					],
					playerStates: initPlayerStates({
						...minimalPlayingState(),
						players: [
							{
								userId: asUserId("bot:1"),
								displayName: "Bot",
								isHost: true,
								ready: true,
								color: "#e74c3c",
								isBot: true,
							},
							{
								userId: asUserId("p2"),
								displayName: "P2",
								isHost: false,
								ready: true,
								color: "#3498db",
							},
						],
					}),
					currentPlayerIndex: 0,
					activeTradeOffers: [openOfferFrom(asUserId("bot:1"))],
				},
				Date.now(),
			),
		}
		expect(canAutoEndTurn(state)).toBe(true)
		expect(autoTurnAction(state)).toBeNull()
	})

	it("still auto-ends turn for humans with an open outgoing offer", () => {
		const state = {
			...withActionTimer(
				{
					...minimalPlayingState(),
					hasRolled: true,
					activeTradeOffers: [openOfferFrom(asUserId("p1"))],
				},
				Date.now(),
			),
		}
		expect(canAutoEndTurn(state)).toBe(true)
		expect(autoTurnAction(state)).toEqual({ type: "end_turn" })
	})

	it("auto-moves robber when robber is pending and discards are done", () => {
		const boardResult = runResult(generateBoard(42))
		expect(boardResult.ok).toBe(true)
		if (!boardResult.ok) return
		const board = boardResult.value

		const state = {
			...minimalPlayingState(),
			board,
			hasRolled: true,
			pendingRobberMove: true,
			pendingDiscard: [],
		}
		const action = autoTurnAction(state)
		expect(action?.type).toBe("move_robber")
	})
})

describe("applyAction turn timers", () => {
	it("sets action deadline after roll_dice", () => {
		const base = minimalPlayingState()
		const state = withRollTimer(base)
		const actionMs = turnActionTimerMs(base)
		const before = Date.now()
		const result = runResult(applyAction(state, { type: "roll_dice" }, asUserId("p1")))
		expect(result.ok).toBe(true)
		if (!result.ok) return
		expect(result.value.turnRollDeadlineMs).toBeNull()
		expect(result.value.hasRolled).toBe(true)
		expect(result.value.turnActionDeadlineMs).toBeGreaterThanOrEqual(before + actionMs - 50)
	})

	it("sets roll deadline for next player on end_turn", () => {
		const now = Date.now()
		const base = minimalPlayingState()
		const state = {
			...base,
			hasRolled: true,
			lastDice: [3, 4] as [number, number],
			turnActionDeadlineMs: now + turnActionTimerMs(base),
		}

		const before = Date.now()
		const ended = runResult(applyAction(state, { type: "end_turn" }, asUserId("p1")))
		expect(ended.ok).toBe(true)
		if (!ended.ok) return
		expect(ended.value.currentPlayerIndex).toBe(1)
		expect(ended.value.turnRollDeadlineMs).toBeGreaterThanOrEqual(before + DICE_ROLL_TIMER_MS)
		expect(ended.value.turnActionDeadlineMs).toBeNull()
	})

	it("does not extend timer when offering a trade", () => {
		const now = Date.now()
		const base = minimalPlayingState()
		const state = {
			...base,
			hasRolled: true,
			lastDice: [3, 4] as [number, number],
			turnActionDeadlineMs: now + turnActionTimerMs(base),
			playerStates: minimalPlayingState().playerStates.map(p =>
				p.userId === "p1" ? { ...p, hand: { lumber: 2, brick: 0, ore: 0, grain: 0, wool: 0 } } : p,
			),
		}
		const deadlineBefore = state.turnActionDeadlineMs

		const offer = runResult(
			applyAction(
				state,
				{
					type: "offer_trade",
					offer: { lumber: 1, brick: 0, ore: 0, grain: 0, wool: 0 },
					request: { lumber: 0, brick: 1, ore: 0, grain: 0, wool: 0 },
				},
				asUserId("p1"),
			),
		)
		expect(offer.ok).toBe(true)
		if (!offer.ok) return
		expect(offer.value.turnActionDeadlineMs).toBe(deadlineBefore)
	})

	it("extends action timer when a dev card is played", () => {
		const boardResult = runResult(generateBoard(42))
		expect(boardResult.ok).toBe(true)
		if (!boardResult.ok) return

		const now = Date.now()
		const base = minimalPlayingState()
		const state = {
			...base,
			board: boardResult.value,
			hasRolled: true,
			lastDice: [3, 4] as [number, number],
			turnActionDeadlineMs: now + turnActionTimerMs(base),
			playerStates: minimalPlayingState().playerStates.map(p =>
				p.userId === "p1"
					? {
							...p,
							devCards: [{ id: asDevCardId("c1"), type: "monopoly" as const, playable: true }],
						}
					: p,
			),
		}
		const deadlineBefore = state.turnActionDeadlineMs

		const played = runResult(
			applyAction(
				state,
				{ type: "play_monopoly", cardId: asDevCardId("c1"), resource: "ore" },
				asUserId("p1"),
			),
		)
		expect(played.ok).toBe(true)
		if (!played.ok) return
		expect(played.value.turnActionDeadlineMs).toBe(deadlineBefore + TURN_DEV_CARD_BONUS_MS)
	})

	it("resumes action timer after the last manual discard", () => {
		const now = Date.now()
		const frozenMs = 50_000
		let state = beginDiscardPhase(
			{
				...minimalPlayingState(),
				hasRolled: true,
				pendingDiscard: [asUserId("p2")],
				pendingRobberMove: true,
				turnActionDeadlineMs: now + frozenMs,
				playerStates: minimalPlayingState().playerStates.map(p =>
					p.userId === "p2"
						? { ...p, hand: { lumber: 4, brick: 4, wool: 0, grain: 0, ore: 0 } }
						: p,
				),
			},
			now,
		)

		const before = Date.now()
		const discarded = runResult(
			applyAction(
				state,
				{ type: "discard", cards: { lumber: 2, brick: 2, wool: 0, grain: 0, ore: 0 } },
				asUserId("p2"),
			),
		)
		expect(discarded.ok).toBe(true)
		if (!discarded.ok) return
		expect(discarded.value.pendingDiscard).toEqual([])
		expect(discarded.value.turnDiscardDeadlineMs).toBeNull()
		expect(discarded.value.turnActionFrozenRemainingMs).toBeNull()
		expect(discarded.value.turnActionDeadlineMs).toBeGreaterThanOrEqual(before + frozenMs - 50)
	})
})
