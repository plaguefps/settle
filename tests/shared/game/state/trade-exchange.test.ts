import type { GameState } from "@/shared/game/protocol/state/game"
import type { TradeOffer } from "@/shared/game/trading/trade-offer"
import { describe, expect, it } from "bun:test"
import { generateBoard } from "@/shared/game/board/generate"
import { defaultRoomSettings } from "@/shared/game/core/room-settings"
import { createInitialGameStateForTest, initPlayerStates } from "@/shared/game/core/state-types"
import { TRADE_OFFER_TIMEOUT_MS } from "@/shared/game/trading/trade"
import { handleOfferTrade, resolveTradeExchange } from "@/shared/game/trading/trade-actions"
import { addResources, emptyHand } from "@/shared/game/types"
import { runResult } from "../../../helpers/effect"
import { asTradeOfferId, asUserId } from "../../../helpers/test-ids"

function baseOffer(overrides: Partial<TradeOffer> = {}): TradeOffer {
	return {
		id: asTradeOfferId("offer-1"),
		fromId: asUserId("p1"),
		toId: null,
		offer: {},
		request: {},
		offerAny: false,
		requestAny: false,
		createdAt: 1_000,
		expiresAt: 1_000 + TRADE_OFFER_TIMEOUT_MS,
		declinedBy: [],
		acceptorGiveByPlayerId: {},
		acceptedPlayerIds: [],
		...overrides,
	}
}

function playingTwoPlayer(seed = 42): GameState {
	const board = runResult(generateBoard(seed))
	if (!board.ok) throw board.error
	const base = createInitialGameStateForTest("r", "R", "p1", "P1", defaultRoomSettings())
	const players = [
		{ userId: asUserId("p1"), displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: asUserId("p2"), displayName: "P2", isHost: false, ready: true, color: "#3498db" },
	]
	return {
		...base,
		phase: "playing",
		players,
		playerStates: initPlayerStates({ ...base, players }),
		board: board.value,
		buildings: [],
		roads: [],
		currentPlayerIndex: 0,
		hasRolled: true,
		lastDice: [3, 4],
		pendingDiscard: [],
		pendingRobberMove: false,
		activeTradeOffers: [],
	}
}

describe("resolveTradeExchange", () => {
	it("requires offererTake at confirm when requestAny is set", () => {
		const offer = baseOffer({
			offer: { wool: 1 },
			request: {},
			requestAny: true,
		})
		const offererHand = addResources(emptyHand(), { wool: 1 })
		const acceptorHand = addResources(emptyHand(), { brick: 1 })
		const acceptorGive = emptyHand()

		const onAccept = runResult(
			resolveTradeExchange(offer, offererHand, acceptorHand, acceptorGive, "accept_trade"),
		)
		expect(onAccept.ok).toBe(true)

		const missingTake = runResult(
			resolveTradeExchange(offer, offererHand, acceptorHand, acceptorGive, "confirm_trade"),
		)
		expect(!missingTake.ok).toBe(true)
		if (!missingTake.ok) {
			expect(missingTake.error._tag).toBe("InvalidActionError")
			expect(missingTake.error.message).toContain("Must specify resources to take")
		}
	})

	it("merges acceptor give and offerer take when both offerAny and requestAny", () => {
		const offer = baseOffer({
			offer: {},
			request: { grain: 1 },
			offerAny: true,
			requestAny: true,
		})
		const offererHand = addResources(emptyHand(), { grain: 2 })
		const acceptorHand = addResources(emptyHand(), { wool: 2, brick: 2 })
		const acceptorGive = { wool: 1 }

		const confirmed = runResult(
			resolveTradeExchange(offer, offererHand, acceptorHand, acceptorGive, "confirm_trade", {
				brick: 1,
			}),
		)
		expect(confirmed.ok).toBe(true)
		if (!confirmed.ok) return

		expect(confirmed.value.acceptorPays).toEqual({ wool: 1, brick: 1 })
		expect(confirmed.value.offererGets).toEqual({ wool: 1, brick: 1 })
		expect(confirmed.value.offererPays).toEqual({ grain: 1 })
		expect(confirmed.value.acceptorGets).toEqual({})
	})

	it("rejects confirm when offererTake exceeds acceptor hand", () => {
		const offer = baseOffer({
			offer: { wool: 1 },
			request: {},
			requestAny: true,
		})
		const offererHand = addResources(emptyHand(), { wool: 1 })
		const acceptorHand = addResources(emptyHand(), { brick: 1 })

		const result = runResult(
			resolveTradeExchange(offer, offererHand, acceptorHand, emptyHand(), "confirm_trade", {
				brick: 2,
			}),
		)
		expect(!result.ok).toBe(true)
	})

	it("rejects trading a resource for itself on confirm", () => {
		const offer = baseOffer({
			offer: { wool: 1 },
			request: {},
			requestAny: true,
		})
		const offererHand = addResources(emptyHand(), { wool: 1 })
		const acceptorHand = addResources(emptyHand(), { wool: 2 })

		const result = runResult(
			resolveTradeExchange(offer, offererHand, acceptorHand, emptyHand(), "confirm_trade", {
				wool: 1,
			}),
		)
		expect(!result.ok).toBe(true)
		if (!result.ok) {
			expect(result.error._tag).toBe("InvalidActionError")
			expect(result.error.message).toContain("itself")
		}
	})
})

describe("handleOfferTrade expiry", () => {
	it("rejects offer when giving and requesting the same resource", () => {
		let state = playingTwoPlayer()
		state = {
			...state,
			playerStates: state.playerStates.map(p =>
				p.userId === "p1" ? { ...p, hand: addResources(emptyHand(), { lumber: 2, brick: 1 }) } : p,
			),
		}
		const result = runResult(
			handleOfferTrade(state, asUserId("p1"), { lumber: 1 }, { lumber: 1 }, false, false),
		)
		expect(!result.ok).toBe(true)
		if (!result.ok) {
			expect(result.error._tag).toBe("InvalidActionError")
			expect(result.error.message).toContain("itself")
		}
	})

	it("sets expiresAt using TRADE_OFFER_TIMEOUT_MS", () => {
		const now = 5_000_000
		const original = Date.now
		Date.now = () => now
		try {
			let state = playingTwoPlayer()
			state = {
				...state,
				playerStates: state.playerStates.map(p =>
					p.userId === "p1" ? { ...p, hand: addResources(emptyHand(), { wool: 1, brick: 1 }) } : p,
				),
			}
			const result = runResult(
				handleOfferTrade(state, asUserId("p1"), { wool: 1 }, { brick: 1 }, false, false),
			)
			expect(result.ok).toBe(true)
			if (!result.ok) return
			const offer = result.value.activeTradeOffers[0]!
			expect(offer.createdAt).toBe(now)
			expect(offer.expiresAt).toBe(now + TRADE_OFFER_TIMEOUT_MS)
			expect(TRADE_OFFER_TIMEOUT_MS).toBe(15_000)
		} finally {
			Date.now = original
		}
	})
})
