import { describe, expect } from "bun:test"
import { tradeOfferAcceptedIds, tradeOfferFirstAcceptor } from "@/shared/game/trading/trade-offer"
import { emptyHand } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

describe("tradeOfferFirstAcceptor", () => {
	it("returns the first entry in acceptedPlayerIds, not object key order", () => {
		const offer = {
			acceptedPlayerIds: [uid("p1"), uid("p2")],
			acceptorGiveByPlayerId: {
				[uid("p2")]: { brick: 1 },
				[uid("p1")]: { brick: 1 },
			},
		}
		expect(tradeOfferAcceptedIds(offer)).toEqual([uid("p1"), uid("p2")])
		expect(tradeOfferFirstAcceptor(offer)).toBe(uid("p1"))
	})

	it("falls back to acceptor keys when acceptedPlayerIds is empty (legacy)", () => {
		const offer = {
			acceptedPlayerIds: [] as ReturnType<typeof uid>[],
			acceptorGiveByPlayerId: { [uid("p1")]: { ...emptyHand(), lumber: 1 } },
		}
		expect(tradeOfferFirstAcceptor(offer)).toBe(uid("p1"))
	})
})
