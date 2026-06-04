import { describe, expect, it } from "bun:test"
import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	BOARD_CONTENT_BOUNDS,
	getBoardDrawOffset,
} from "@/frontend/components/board/board-bounds"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { portBoundsSignRadius } from "@/frontend/components/board/port-layout"
import { computePortPlacement } from "@/shared/game/board/port-placement"
import { hexCenter, HEX_COUNT, intersectionPositions } from "@/shared/game/topology/hexes"
import { PORT_SLOTS } from "@/shared/game/topology/port-slots"

describe("board bounds", () => {
	it("places every hex and port inside the logical canvas", () => {
		const { offsetX, offsetY } = getBoardDrawOffset()
		const positions = intersectionPositions(BOARD_HEX_SIZE)

		for (let h = 0; h < HEX_COUNT; h++) {
			const center = hexCenter(h, BOARD_HEX_SIZE)
			const x = center.x + offsetX
			const y = center.y + offsetY
			expect(x).toBeGreaterThanOrEqual(0)
			expect(y).toBeGreaterThanOrEqual(0)
			expect(x).toBeLessThanOrEqual(BOARD_CANVAS_WIDTH)
			expect(y).toBeLessThanOrEqual(BOARD_CANVAS_HEIGHT)
		}

		for (const slot of PORT_SLOTS) {
			const p = computePortPlacement(slot.intersectionIds, positions, BOARD_HEX_SIZE)
			if (!p) continue
			const signR = portBoundsSignRadius(p.scale)
			const points = [
				[p.leftX + offsetX, p.leftY + offsetY],
				[p.rightX + offsetX, p.rightY + offsetY],
				[p.boatX + offsetX, p.boatY + offsetY],
			]
			for (const [x, y] of points) {
				expect(x).toBeGreaterThanOrEqual(-signR)
				expect(y).toBeGreaterThanOrEqual(-signR)
				expect(x).toBeLessThanOrEqual(BOARD_CANVAS_WIDTH + signR)
				expect(y).toBeLessThanOrEqual(BOARD_CANVAS_HEIGHT + signR)
			}
		}
	})

	it("uses a stable center within the measured bitmap", () => {
		expect(BOARD_CONTENT_BOUNDS.centerX).toBe(BOARD_CANVAS_WIDTH / 2)
		expect(BOARD_CONTENT_BOUNDS.centerY).toBe(BOARD_CANVAS_HEIGHT / 2)
		expect(BOARD_CANVAS_WIDTH).toBeGreaterThan(0)
		expect(BOARD_CANVAS_HEIGHT).toBeGreaterThan(0)
	})
})
