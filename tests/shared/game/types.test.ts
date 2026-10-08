import { describe, expect } from "bun:test"
import fc from "fast-check"
import {
	addResources,
	creditBank,
	debitBank,
	emptyHand,
	hasResources,
	RESOURCES,
	subtractResources,
	toResourceHand,
	type ResourceHand,
} from "@/shared/game/types"
import { it } from "../../alchemy-test"
import { partialHandArb, resourceHandArb } from "../../helpers/arbitraries"

describe("emptyHand", () => {
	it("should return zero for every resource", () => {
		// Arrange / Act
		const hand = emptyHand()

		// Assert
		for (const r of RESOURCES) {
			expect(hand[r]).toBe(0)
		}
	})
})

describe("toResourceHand", () => {
	it("should fill missing resources with zero", () => {
		fc.assert(
			fc.property(partialHandArb, partial => {
				// Arrange / Act
				const hand = toResourceHand(partial)

				// Assert
				for (const r of RESOURCES) {
					expect(hand[r]).toBe(partial[r] ?? 0)
				}
			}),
		)
	})

	it("should treat null and undefined as an empty hand", () => {
		// Arrange / Act / Assert
		expect(toResourceHand(null)).toEqual(emptyHand())
		expect(toResourceHand(undefined)).toEqual(emptyHand())
	})
})

describe("addResources", () => {
	it("should add each resource independently", () => {
		fc.assert(
			fc.property(resourceHandArb, partialHandArb, (hand, delta) => {
				// Arrange / Act
				const next = addResources(hand, delta)

				// Assert
				for (const r of RESOURCES) {
					expect(next[r]).toBe(hand[r] + (delta[r] ?? 0))
				}
			}),
		)
	})

	it("should not mutate the input hand", () => {
		fc.assert(
			fc.property(resourceHandArb, partialHandArb, (hand, delta) => {
				// Arrange
				const snapshot = { ...hand }

				// Act
				addResources(hand, delta)

				// Assert
				expect(hand).toEqual(snapshot)
			}),
		)
	})
})

describe("hasResources", () => {
	it("should be true iff every resource in cost is covered by the hand", () => {
		fc.assert(
			fc.property(resourceHandArb, partialHandArb, (hand, cost) => {
				// Arrange
				const expected = RESOURCES.every(r => hand[r] >= (cost[r] ?? 0))

				// Act
				const actual = hasResources(hand, cost)

				// Assert
				expect(actual).toBe(expected)
			}),
		)
	})
})

describe("subtractResources", () => {
	it("should round-trip with addResources when the hand covers the cost", () => {
		fc.assert(
			fc.property(resourceHandArb, partialHandArb, (base, cost) => {
				// Arrange — build a hand that always covers `cost`
				const hand = addResources(base, cost)

				// Act
				const restored = subtractResources(addResources(hand, cost), cost)

				// Assert
				expect(restored).toEqual(hand)
			}),
		)
	})

	it("should subtract each resource independently", () => {
		fc.assert(
			fc.property(resourceHandArb, partialHandArb, (hand, cost) => {
				// Arrange / Act
				const next = subtractResources(hand, cost)

				// Assert
				for (const r of RESOURCES) {
					expect(next[r]).toBe(hand[r] - (cost[r] ?? 0))
				}
			}),
		)
	})
})

describe("creditBank", () => {
	it("should behave like addResources", () => {
		fc.assert(
			fc.property(resourceHandArb, partialHandArb, (stock, delta) => {
				// Arrange / Act / Assert
				expect(creditBank(stock, delta)).toEqual(addResources(stock, delta))
			}),
		)
	})
})

describe("debitBank", () => {
	it("should never produce negative stock", () => {
		fc.assert(
			fc.property(resourceHandArb, partialHandArb, (stock, delta) => {
				// Arrange / Act
				const next = debitBank(stock, delta)

				// Assert
				for (const r of RESOURCES) {
					expect(next[r]).toBeGreaterThanOrEqual(0)
					expect(next[r]).toBe(Math.max(0, stock[r] - (delta[r] ?? 0)))
				}
			}),
		)
	})

	it("should restore stock via creditBank when stock covers the debit", () => {
		fc.assert(
			fc.property(resourceHandArb, resourceHandArb, (base, delta) => {
				// Arrange — stock always covers delta
				const stock = addResources(base, delta)

				// Act
				const restored = creditBank(debitBank(stock, delta), delta)

				// Assert
				expect(restored).toEqual(stock)
			}),
		)
	})
})

describe("resource helpers composition", () => {
	it("should keep emptyHand as the additive identity", () => {
		fc.assert(
			fc.property(resourceHandArb, (hand: ResourceHand) => {
				// Arrange / Act / Assert
				expect(addResources(hand, emptyHand())).toEqual(hand)
				expect(addResources(emptyHand(), hand)).toEqual(hand)
			}),
		)
	})
})
