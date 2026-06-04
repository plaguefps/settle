import { describe, expect, it } from "bun:test"
import { tradeOfferAcceptedIds, tradeOfferFirstAcceptor } from "@/shared/game/trading/trade-offer"
import { emptyHand } from "@/shared/game/types"

describe("tradeOfferFirstAcceptor", () => {
	it("returns the first entry in acceptedPlayerIds, not object key order", () => {
		const offer = {
			acceptedPlayerIds: ["p1", "p2"],
			acceptorGiveByPlayerId: {
				p2: { brick: 1 },
				p1: { brick: 1 },
			},
		}
		expect(tradeOfferAcceptedIds(offer)).toEqual(["p1", "p2"])
		expect(tradeOfferFirstAcceptor(offer)).toBe("p1")
	})

	it("falls back to acceptor keys when acceptedPlayerIds is empty (legacy)", () => {
		const offer = {
			acceptedPlayerIds: [] as string[],
			acceptorGiveByPlayerId: { p1: { ...emptyHand(), lumber: 1 } },
		}
		expect(tradeOfferFirstAcceptor(offer)).toBe("p1")
	})
})
