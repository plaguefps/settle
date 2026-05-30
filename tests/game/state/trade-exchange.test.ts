import type { TradeOffer } from "@/game/rules/trade-offer"
import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { generateBoard } from "@/game/board/generate"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { TRADE_OFFER_TIMEOUT_MS } from "@/game/rules/trade"
import { handleOfferTrade, resolveTradeExchange } from "@/game/state/trade-actions"
import { createInitialGameState, initPlayerStates, type GameState } from "@/game/state/types"
import { addResources, emptyHand } from "@/game/types"

function baseOffer(overrides: Partial<TradeOffer> = {}): TradeOffer {
	return {
		id: "offer-1",
		fromId: "p1",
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
	const board = generateBoard(seed)
	if (!Result.isOk(board)) throw board.error
	const base = createInitialGameState("r", "R", "p1", "P1", roomSettingsSchema.parse({}))
	const players = [
		{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
		{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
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

		const onAccept = resolveTradeExchange(
			offer,
			offererHand,
			acceptorHand,
			acceptorGive,
			"accept_trade",
		)
		expect(Result.isOk(onAccept)).toBe(true)

		const missingTake = resolveTradeExchange(
			offer,
			offererHand,
			acceptorHand,
			acceptorGive,
			"confirm_trade",
		)
		expect(Result.isError(missingTake)).toBe(true)
		if (Result.isError(missingTake)) {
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

		const confirmed = resolveTradeExchange(
			offer,
			offererHand,
			acceptorHand,
			acceptorGive,
			"confirm_trade",
			{ brick: 1 },
		)
		expect(Result.isOk(confirmed)).toBe(true)
		if (!Result.isOk(confirmed)) return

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

		const result = resolveTradeExchange(
			offer,
			offererHand,
			acceptorHand,
			emptyHand(),
			"confirm_trade",
			{ brick: 2 },
		)
		expect(Result.isError(result)).toBe(true)
	})
})

describe("handleOfferTrade expiry", () => {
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
			const result = handleOfferTrade(state, "p1", { wool: 1 }, { brick: 1 }, false, false)
			expect(Result.isOk(result)).toBe(true)
			if (!Result.isOk(result)) return
			const offer = result.value.activeTradeOffers[0]!
			expect(offer.createdAt).toBe(now)
			expect(offer.expiresAt).toBe(now + TRADE_OFFER_TIMEOUT_MS)
			expect(TRADE_OFFER_TIMEOUT_MS).toBe(15_000)
		} finally {
			Date.now = original
		}
	})
})
