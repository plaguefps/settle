import { describe, expect } from "bun:test"
import fc from "fast-check"
import {
	distributeHexProduction,
	resourceCountInRecord,
	sortProducersByPriority,
	type HexProducer,
} from "@/shared/game/rules/bank-production"
import { INITIAL_BANK_STOCK_PER_RESOURCE } from "@/shared/game/trading/trade"
import { RESOURCES, type ResourceHand } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { distinctUserIdsArb, partialHandArb } from "../../../helpers/arbitraries"

describe("sortProducersByPriority", () => {
	it("should order known producers by priority list index", () => {
		fc.assert(
			fc.property(distinctUserIdsArb(3), ids => {
				// Arrange
				const producers: HexProducer[] = [
					{ playerId: ids[2]!, amount: 1 },
					{ playerId: ids[0]!, amount: 2 },
					{ playerId: ids[1]!, amount: 3 },
				]

				// Act
				const sorted = sortProducersByPriority(producers, ids)

				// Assert
				expect(sorted.map(p => p.playerId)).toEqual(ids)
			}),
		)
	})
})

describe("distributeHexProduction", () => {
	it("should distribute at most the available stock", () => {
		fc.assert(
			fc.property(
				fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE * 2 }),
				distinctUserIdsArb(3),
				fc.array(fc.nat({ max: 4 }), { minLength: 1, maxLength: 3 }),
				(stock, ids, amounts) => {
					// Arrange
					const producers = amounts.map((amount, i) => ({
						playerId: ids[i]!,
						amount,
					}))

					// Act
					const { grants, distributed, shortfall } = distributeHexProduction(stock, producers, ids)

					// Assert
					const grantSum = [...grants.values()].reduce((a, b) => a + b, 0)
					const demand = producers.reduce((sum, p) => sum + p.amount, 0)
					expect(distributed).toBe(grantSum)
					expect(distributed).toBeLessThanOrEqual(stock)
					expect(distributed).toBeLessThanOrEqual(demand)
					for (const p of producers) {
						expect(grants.get(p.playerId) ?? 0).toBeLessThanOrEqual(p.amount)
					}
					expect(shortfall).toBe(demand > 0 && distributed < demand)
				},
			),
		)
	})

	it("should never grant more than a producer demanded", () => {
		fc.assert(
			fc.property(
				fc.nat({ max: INITIAL_BANK_STOCK_PER_RESOURCE * 2 }),
				distinctUserIdsArb(4),
				fc.array(fc.nat({ max: 4 }), { minLength: 1, maxLength: 4 }),
				(stock, ids, amounts) => {
					// Arrange
					const producers = amounts.map((amount, i) => ({
						playerId: ids[i]!,
						amount,
					}))

					// Act
					const { grants } = distributeHexProduction(stock, producers, ids)

					// Assert
					for (const p of producers) {
						expect(grants.get(p.playerId) ?? 0).toBeLessThanOrEqual(p.amount)
					}
				},
			),
		)
	})

	it("should prefer earlier priority players under scarcity with equal demand", () => {
		fc.assert(
			fc.property(fc.integer({ min: 1, max: 8 }), distinctUserIdsArb(3), (demandEach, ids) => {
				// Arrange
				const stock = demandEach * 3 - 1
				const producers = ids.map(playerId => ({ playerId, amount: demandEach }))

				// Act
				const { grants } = distributeHexProduction(stock, producers, ids)

				// Assert
				const g0 = grants.get(ids[0]!) ?? 0
				const g1 = grants.get(ids[1]!) ?? 0
				const g2 = grants.get(ids[2]!) ?? 0
				expect(g0).toBeGreaterThanOrEqual(g1)
				expect(g1).toBeGreaterThanOrEqual(g2)
			}),
		)
	})
})

describe("resourceCountInRecord", () => {
	it("should sum every resource key", () => {
		fc.assert(
			fc.property(partialHandArb, (resources: Partial<ResourceHand>) => {
				// Arrange
				const expected = RESOURCES.reduce((sum, r) => sum + (resources[r] ?? 0), 0)

				// Act / Assert
				expect(resourceCountInRecord(resources)).toBe(expected)
			}),
		)
	})
})
