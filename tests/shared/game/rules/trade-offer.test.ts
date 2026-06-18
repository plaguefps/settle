import { describe, expect, it } from "bun:test"
import { tradeOfferAcceptedIds, tradeOfferFirstAcceptor } from "@/shared/game/trading/trade-offer"
import { emptyHand } from "@/shared/game/types"
import { asUserId } from "../../../helpers/test-ids"

describe("tradeOfferFirstAcceptor", () => {
	it("returns the first entry in acceptedPlayerIds, not object key order", () => {
		const offer = {
			acceptedPlayerIds: [asUserId("p1"), asUserId("p2")],
			acceptorGiveByPlayerId: {
				[asUserId("p2")]: { brick: 1 },
				[asUserId("p1")]: { brick: 1 },
			},
		}
		expect(tradeOfferAcceptedIds(offer)).toEqual([asUserId("p1"), asUserId("p2")])
		expect(tradeOfferFirstAcceptor(offer)).toBe(asUserId("p1"))
	})

	it("falls back to acceptor keys when acceptedPlayerIds is empty (legacy)", () => {
		const offer = {
			acceptedPlayerIds: [] as ReturnType<typeof asUserId>[],
			acceptorGiveByPlayerId: { [asUserId("p1")]: { ...emptyHand(), lumber: 1 } },
		}
		expect(tradeOfferFirstAcceptor(offer)).toBe(asUserId("p1"))
	})
})
