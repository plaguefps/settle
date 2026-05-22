import { describe, expect, it } from "vitest"
import { distributeHexProduction, sortProducersByPriority } from "@/game/rules/bank-production"

describe("distributeHexProduction", () => {
	const priority = ["p1", "p2", "p3"]

	it("grants full demand when bank has enough", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			5,
			[
				{ playerId: "p1", amount: 2 },
				{ playerId: "p2", amount: 1 },
			],
			priority,
		)
		expect(shortfall).toBe(false)
		expect(distributed).toBe(3)
		expect(grants.get("p1")).toBe(2)
		expect(grants.get("p2")).toBe(1)
	})

	it("prioritizes active player in round-robin when stock is partial", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			3,
			[
				{ playerId: "p2", amount: 2 },
				{ playerId: "p1", amount: 2 },
			],
			priority,
		)
		expect(shortfall).toBe(true)
		expect(distributed).toBe(3)
		expect(grants.get("p1")).toBe(2)
		expect(grants.get("p2")).toBe(1)
	})

	it("reports shortfall when stock is zero", () => {
		const { grants, distributed, shortfall } = distributeHexProduction(
			0,
			[{ playerId: "p1", amount: 1 }],
			priority,
		)
		expect(shortfall).toBe(true)
		expect(distributed).toBe(0)
		expect(grants.size).toBe(0)
	})
})

describe("sortProducersByPriority", () => {
	it("orders producers by priority list", () => {
		const sorted = sortProducersByPriority(
			[
				{ playerId: "p3", amount: 1 },
				{ playerId: "p1", amount: 1 },
			],
			["p1", "p2", "p3"],
		)
		expect(sorted.map(p => p.playerId)).toEqual(["p1", "p3"])
	})
})
