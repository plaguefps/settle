import type { TradeOffer } from "@/shared/game/trading/trade-offer"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import { TRADE_OFFER_TIMEOUT_MS, sumHand, tradeSidesOverlap } from "@/shared/game/trading/trade"
import { resolveTradeExchange } from "@/shared/game/trading/trade-actions"
import { addResources, emptyHand, type ResourceHand } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { partialHandArb, resourceHandArb } from "../../../helpers/arbitraries"
import { runResult } from "../../../helpers/effect"
import { offer, uid } from "../../../helpers/test-ids"

function baseOffer(overrides: Partial<TradeOffer> = {}): TradeOffer {
	return {
		id: offer("offer-1"),
		fromId: uid("p1"),
		toId: null,
		offer: { lumber: 1 },
		request: { brick: 1 },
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

describe("resolveTradeExchange", () => {
	it("should conserve total cards across both players on a concrete exchange", () => {
		fc.assert(
			fc.property(resourceHandArb, resourceHandArb, (extraOfferer, extraAcceptor) => {
				// Arrange — both sides can pay a fixed 1:1 lumber/brick trade
				const offerSide = { lumber: 1 }
				const requestSide = { brick: 1 }
				const offererHand = addResources(addResources(emptyHand(), offerSide), extraOfferer)
				const acceptorHand = addResources(addResources(emptyHand(), requestSide), extraAcceptor)
				const trade = baseOffer({ offer: offerSide, request: requestSide })

				// Act
				const result = runResult(
					resolveTradeExchange(trade, offererHand, acceptorHand, undefined, "confirm_trade"),
				)

				// Assert
				expect(result.ok).toBe(true)
				if (!result.ok) return
				const { offererPays, offererGets, acceptorPays, acceptorGets } = result.value
				expect(sumHand(offererPays) + sumHand(acceptorPays)).toBe(
					sumHand(offererGets) + sumHand(acceptorGets),
				)
				expect(tradeSidesOverlap(offererPays, offererGets)).toBe(false)
				expect(tradeSidesOverlap(acceptorPays, acceptorGets)).toBe(false)
			}),
		)
	})

	it("should fail when the offerer cannot pay a concrete offer", () => {
		fc.assert(
			fc.property(partialHandArb, shortfall => {
				// Arrange — offerer lacks the required lumber
				const trade = baseOffer({ offer: { lumber: 2 }, request: { brick: 1 } })
				const offererHand: ResourceHand = {
					...emptyHand(),
					...shortfall,
					lumber: 0,
				}
				const acceptorHand = addResources(emptyHand(), { brick: 1 })

				// Act
				const result = runResult(
					resolveTradeExchange(trade, offererHand, acceptorHand, undefined, "confirm_trade"),
				)

				// Assert
				expect(result.ok).toBe(false)
			}),
		)
	})
})
