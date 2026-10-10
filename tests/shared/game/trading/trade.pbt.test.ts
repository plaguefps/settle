import { describe, expect, it } from "bun:test"
import fc from "fast-check"
import {
	bankTradeReceiveCredits,
	canCancelTrade,
	canConfirmTrade,
	concretePlayerTradeSidesValid,
	getResourceBankRate,
	sumHand,
	tradeOfferConfirmer,
	tradeSidesOverlap,
	type PortAccess,
} from "@/shared/game/trading/trade"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { boundedResourceHandArb, partialHandArb, resourceArb } from "../../../helpers/arbitraries"
import { uid } from "../../../helpers/test-ids"

const portAccessArb: fc.Arbitrary<PortAccess> = fc.record({
	special2: fc.subarray(RESOURCES, { minLength: 0 }).map(rs => new Set<Resource>(rs)),
	generic3: fc.boolean(),
})

describe("sumHand", () => {
	it("should equal the sum of every resource count", () => {
		fc.assert(
			fc.property(partialHandArb, hand => {
				const expected = RESOURCES.reduce((n, r) => n + (hand[r] ?? 0), 0)

				expect(sumHand(hand)).toBe(expected)
			}),
		)
	})
})

describe("tradeSidesOverlap", () => {
	it("should detect any resource present on both sides", () => {
		fc.assert(
			fc.property(partialHandArb, partialHandArb, (a, b) => {
				const expected = RESOURCES.some(r => (a[r] ?? 0) > 0 && (b[r] ?? 0) > 0)

				expect(tradeSidesOverlap(a, b)).toBe(expected)
			}),
		)
	})

	it("should never overlap a hand with an empty opposite side", () => {
		fc.assert(
			fc.property(partialHandArb, hand => {
				expect(tradeSidesOverlap(hand, {})).toBe(false)
				expect(tradeSidesOverlap({}, hand)).toBe(false)
			}),
		)
	})
})

describe("concretePlayerTradeSidesValid", () => {
	it("should always accept mystery sides", () => {
		fc.assert(
			fc.property(partialHandArb, partialHandArb, fc.boolean(), (give, receive, offerAny) => {
				expect(concretePlayerTradeSidesValid(give, receive, offerAny, true)).toBe(true)
				expect(concretePlayerTradeSidesValid(give, receive, true, offerAny)).toBe(true)
			}),
		)
	})

	it("should reject overlapping concrete sides", () => {
		fc.assert(
			fc.property(partialHandArb, partialHandArb, (give, receive) => {
				expect(concretePlayerTradeSidesValid(give, receive, false, false)).toBe(
					!tradeSidesOverlap(give, receive),
				)
			}),
		)
	})
})

describe("getResourceBankRate", () => {
	it("should prefer 2:1 special ports over 3:1 and 4:1", () => {
		fc.assert(
			fc.property(portAccessArb, resourceArb, (access, resource) => {
				const rate = getResourceBankRate(access, resource)

				if (access.special2.has(resource)) expect(rate).toBe(2)
				else if (access.generic3) expect(rate).toBe(3)
				else expect(rate).toBe(4)
			}),
		)
	})
})

describe("bankTradeReceiveCredits", () => {
	it("should compute credits as the sum of give/rate when every bundle is exact", () => {
		fc.assert(
			fc.property(portAccessArb, boundedResourceHandArb, (access, give) => {
				const snapped: Partial<ResourceHand> = {}
				let expectedCredits = 0
				for (const r of RESOURCES) {
					const rate = getResourceBankRate(access, r)
					const bundles = Math.floor(give[r] / rate)
					if (bundles <= 0) continue
					snapped[r] = bundles * rate
					expectedCredits += bundles
				}

				const result = bankTradeReceiveCredits(snapped, access)

				if (expectedCredits <= 0) {
					expect(result.ok).toBe(false)
				} else {
					expect(result).toEqual({ ok: true, credits: expectedCredits })
				}
			}),
		)
	})

	it("should reject a give side with a non-multiple bundle", () => {
		fc.assert(
			fc.property(
				portAccessArb,
				resourceArb,
				fc.integer({ min: 0, max: 10 }),
				(access, resource, bundles) => {
					const rate = getResourceBankRate(access, resource)
					const remainder = (bundles % (rate - 1)) + 1
					const giveCount = bundles * rate + remainder
					const give = { [resource]: giveCount }

					const result = bankTradeReceiveCredits(give, access)

					expect(result.ok).toBe(false)
				},
			),
		)
	})
})

describe("tradeOfferConfirmer", () => {
	it("should be toId when present, otherwise fromId", () => {
		fc.assert(
			fc.property(fc.boolean(), hasTarget => {
				const fromId = uid("from")
				const toId = hasTarget ? uid("to") : null
				const offer = { fromId, toId }

				expect(tradeOfferConfirmer(offer)).toBe(toId ?? fromId)
			}),
		)
	})
})

describe("canConfirmTrade", () => {
	it("should allow only the confirmer", () => {
		fc.assert(
			fc.property(fc.boolean(), fc.constantFrom("from", "to", "other"), (hasTarget, who) => {
				const fromId = uid("from")
				const toId = hasTarget ? uid("to") : null
				const offer = { fromId, toId }
				const playerId = who === "from" ? fromId : who === "to" ? uid("to") : uid("other")

				expect(canConfirmTrade(offer, playerId)).toBe(tradeOfferConfirmer(offer) === playerId)
			}),
		)
	})
})

describe("canCancelTrade", () => {
	it("should allow the creator or the confirmer", () => {
		fc.assert(
			fc.property(fc.boolean(), fc.constantFrom("from", "to", "other"), (hasTarget, who) => {
				const fromId = uid("from")
				const toId = hasTarget ? uid("to") : null
				const offer = { fromId, toId }
				const playerId = who === "from" ? fromId : who === "to" ? uid("to") : uid("other")

				expect(canCancelTrade(offer, playerId)).toBe(
					fromId === playerId || canConfirmTrade(offer, playerId),
				)
			}),
		)
	})
})
