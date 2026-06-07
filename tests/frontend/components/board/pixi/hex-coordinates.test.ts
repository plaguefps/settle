import { describe, expect, it } from "bun:test"
import { getBoardDrawOffset } from "@/frontend/components/board/board-bounds"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	axialForHex,
	boardBitmapToTopology,
	cubeFromAxial,
	fitBoardToViewport,
	hexBitmapCenter,
	hexPixelCenter,
	viewportToTopology,
} from "@/frontend/components/board/pixi/hex-coordinates"
import { hexCenter } from "@/shared/game/topology/hexes"

describe("hex-coordinates", () => {
	it("converts axial to cube with zero sum", () => {
		const axial = axialForHex(9)
		const cube = cubeFromAxial(axial)
		expect(cube.q + cube.r + cube.s).toBe(0)
	})

	it("matches shared hex center helper", () => {
		expect(hexPixelCenter(4)).toEqual(hexCenter(4, BOARD_HEX_SIZE))
	})

	it("applies board draw offset in bitmap centers", () => {
		const { offsetX, offsetY } = getBoardDrawOffset()
		const topo = hexPixelCenter(4)
		const bitmap = hexBitmapCenter(4)
		expect(bitmap.x).toBe(topo.x + offsetX)
		expect(bitmap.y).toBe(topo.y + offsetY)
	})

	it("round-trips viewport to topology", () => {
		const viewport = { width: 800, height: 600 }
		const fit = fitBoardToViewport(viewport.width, viewport.height)
		const screen = { x: 400, y: 300 }
		const topo = viewportToTopology(
			screen.x,
			screen.y,
			viewport.width,
			viewport.height,
			0,
			0,
			fit.zoom,
		)
		const center = hexPixelCenter(9)
		expect(Math.hypot(topo.x - center.x, topo.y - center.y)).toBeLessThan(BOARD_HEX_SIZE * 2)
	})

	it("inverts bitmap offset", () => {
		const { offsetX, offsetY } = getBoardDrawOffset()
		const topo = boardBitmapToTopology(100 + offsetX, 200 + offsetY)
		expect(topo).toEqual({ x: 100, y: 200 })
	})
})
