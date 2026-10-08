import type { PlayerState } from "@/shared/game/protocol/state/game"
import { describe, expect } from "bun:test"
import fc from "fast-check"
import {
	consumePiece,
	hasPiece,
	pieceStock,
	returnSettlementPiece,
} from "@/shared/game/core/piece-stock"
import { PIECES, type Piece, type ProductionStock } from "@/shared/game/types"
import { it } from "../../../alchemy-test"
import { uid } from "../../../helpers/test-ids"

const productionStockArb: fc.Arbitrary<ProductionStock> = fc.record({
	roads: fc.nat(),
	settlements: fc.nat(),
	cities: fc.nat(),
})

const pieceArb: fc.Arbitrary<Piece> = fc.constantFrom(...PIECES)

function playerWithStock(productionStock: ProductionStock): PlayerState {
	return {
		userId: uid("p1"),
		displayName: "P1",
		color: "#e74c3c",
		hand: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 },
		devCards: [],
		knightsPlayed: 0,
		freeRoads: 0,
		victoryPointCards: 0,
		productionStock,
	}
}

describe("hasPiece", () => {
	it("should be true if piece stock is greater than zero", () => {
		fc.assert(
			fc.property(productionStockArb, pieceArb, (stock, piece) => {
				// Arrange
				const ps = playerWithStock(stock)

				// Act / Assert
				expect(hasPiece(ps, piece)).toBe(pieceStock(ps, piece) > 0)
			}),
		)
	})
})

describe("pieceStock", () => {
	it("should read the matching production stock field", () => {
		fc.assert(
			fc.property(productionStockArb, pieceArb, (stock, piece) => {
				// Arrange
				const ps = playerWithStock(stock)

				// Act
				const count = pieceStock(ps, piece)

				// Assert
				if (piece === "road") expect(count).toBe(stock.roads)
				else if (piece === "settlement") expect(count).toBe(stock.settlements)
				else expect(count).toBe(stock.cities)
			}),
		)
	})
})

describe("consumePiece", () => {
	it("should decrement the matching piece by one", () => {
		fc.assert(
			fc.property(productionStockArb, pieceArb, (stock, piece) => {
				// Arrange
				const ps = playerWithStock(stock)
				const before = pieceStock(ps, piece)

				// Act
				const next = consumePiece(ps, piece)

				// Assert
				expect(pieceStock(next, piece)).toBe(before - 1)
				for (const other of PIECES) {
					if (other === piece) continue
					expect(pieceStock(next, other)).toBe(pieceStock(ps, other))
				}
			}),
		)
	})
})

describe("returnSettlementPiece", () => {
	it("should increment settlements by one without touching roads or cities", () => {
		fc.assert(
			fc.property(productionStockArb, stock => {
				// Arrange
				const ps = playerWithStock(stock)

				// Act
				const next = returnSettlementPiece(ps)

				// Assert
				expect(pieceStock(next, "settlement")).toBe(pieceStock(ps, "settlement") + 1)
				expect(pieceStock(next, "road")).toBe(pieceStock(ps, "road"))
				expect(pieceStock(next, "city")).toBe(pieceStock(ps, "city"))
			}),
		)
	})

	it("should undo consumePiece for a settlement", () => {
		fc.assert(
			fc.property(
				fc.record({
					roads: fc.nat(),
					settlements: fc.nat().map(n => n + 1),
					cities: fc.nat(),
				}),
				stock => {
					// Arrange
					const ps = playerWithStock(stock)

					// Act
					const restored = returnSettlementPiece(consumePiece(ps, "settlement"))

					// Assert
					expect(restored.productionStock).toEqual(ps.productionStock)
				},
			),
		)
	})
})
