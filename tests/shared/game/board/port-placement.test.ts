import { describe, expect } from "bun:test"
import { computePortPlacement } from "@/shared/game/board/port-placement"
import { intersectionPositions } from "@/shared/game/topology/hexes"
import { PORT_SLOTS } from "@/shared/game/topology/port-slots"
import { it } from "../../../alchemy-test"

const hexSize = 50

describe("computePortPlacement", () => {
	const positions = intersectionPositions(hexSize)

	it("orders shore vertices left-to-right when viewed from the water", () => {
		for (const slot of PORT_SLOTS) {
			const p = computePortPlacement(slot.intersectionIds, positions, hexSize)!
			const mx = (p.leftX + p.rightX) / 2
			const my = (p.leftY + p.rightY) / 2
			const dx = p.rightX - p.leftX
			const dy = p.rightY - p.leftY
			let ox = -dy
			let oy = dx
			if (ox * mx + oy * my < 0) {
				ox = -ox
				oy = -oy
			}
			const crossOut = (px: number, py: number) => ox * py - oy * px
			expect(crossOut(p.leftX - mx, p.leftY - my)).toBeLessThanOrEqual(
				crossOut(p.rightX - mx, p.rightY - my),
			)
		}
	})

	it("places the boat in the water between ordered shore vertices", () => {
		for (const slot of PORT_SLOTS) {
			const p = computePortPlacement(slot.intersectionIds, positions, hexSize)!
			const mx = (p.leftX + p.rightX) / 2
			const my = (p.leftY + p.rightY) / 2
			const coastLen = Math.hypot(p.rightX - p.leftX, p.rightY - p.leftY)
			const boatDist = Math.hypot(p.boatX - mx, p.boatY - my)
			expect(boatDist).toBeCloseTo(20.95238095238096, 10)
			expect(boatDist).toBeLessThan(coastLen * 0.8)

			const leftToBoat = { x: p.boatX - p.leftX, y: p.boatY - p.leftY }
			const rightToBoat = { x: p.boatX - p.rightX, y: p.boatY - p.rightY }
			const cross = leftToBoat.x * rightToBoat.y - leftToBoat.y * rightToBoat.x
			expect(cross).toBeLessThan(0)
		}
	})
})
