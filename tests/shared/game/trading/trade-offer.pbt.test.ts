import type { TradeOffer } from "@/shared/game/trading/trade-offer"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { TRADE_OFFER_TIMEOUT_MS } from "@/shared/game/trading/trade"
import {
	hasAcceptedTrade,
	tradeOfferAcceptedIds,
	tradeOfferFirstAcceptor,
} from "@/shared/game/trading/trade-offer"
import { it } from "../../../alchemy-test"
import { partialHandArb } from "../../../helpers/arbitraries"
import { offer, uid } from "../../../helpers/test-ids"

function baseOffer(overrides: Partial<TradeOffer> = {}): TradeOffer {
	return {
		id: offer("offer-1"),
		fromId: uid("from"),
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

describe("tradeOfferAcceptedIds", () => {
	it("should preserve first-come-first-served order from acceptedPlayerIds", () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(fc.integer({ min: 1, max: 20 }), { minLength: 1, maxLength: 5 }),
				ids => {
					// Arrange
					const acceptedPlayerIds = ids.map(n => uid(`a${n}`))
					const acceptorGiveByPlayerId = Object.fromEntries(
						acceptedPlayerIds.map(id => [id, { lumber: 1 }]),
					)
					const trade = baseOffer({ acceptedPlayerIds, acceptorGiveByPlayerId })

					// Act
					const ordered = tradeOfferAcceptedIds(trade)

					// Assert
					expect(ordered).toEqual(acceptedPlayerIds)
					expect(tradeOfferFirstAcceptor(trade)).toBe(acceptedPlayerIds[0]!)
				},
			),
		)
	})

	it("should fall back to object key order when acceptedPlayerIds is empty", () => {
		fc.assert(
			fc.property(
				fc.uniqueArray(fc.integer({ min: 1, max: 20 }), { minLength: 1, maxLength: 4 }),
				ids => {
					// Arrange
					const acceptorGiveByPlayerId = Object.fromEntries(
						ids.map(n => [uid(`a${n}`), { brick: 1 }]),
					)
					const trade = baseOffer({
						acceptedPlayerIds: [],
						acceptorGiveByPlayerId,
					})

					// Act
					const ordered = tradeOfferAcceptedIds(trade)

					// Assert
					const expectedIds = ids.map(n => uid(`a${n}`))
					expect(ordered).toEqual(expectedIds)
					expect(tradeOfferFirstAcceptor(trade)).toBe(ordered[0] ?? null)
				},
			),
		)
	})
})

describe("hasAcceptedTrade", () => {
	it("should be true iff the player is in acceptorGiveByPlayerId", () => {
		fc.assert(
			fc.property(partialHandArb, fc.boolean(), (give, include) => {
				// Arrange
				const playerId = uid("acceptor")
				const trade = baseOffer({
					acceptorGiveByPlayerId: include ? { [playerId]: give } : {},
				})

				// Act / Assert
				expect(hasAcceptedTrade(trade, playerId)).toBe(include)
			}),
		)
	})
})

describe("tradeOfferFirstAcceptor", () => {
	it("should return null when nobody has accepted", () => {
		// Arrange
		const trade = baseOffer()

		// Act / Assert
		expect(tradeOfferFirstAcceptor(trade)).toBeNull()
	})
})
