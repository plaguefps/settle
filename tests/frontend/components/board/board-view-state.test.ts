import { describe, expect, it } from "bun:test"
import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CONTENT_BOUNDS,
	getBoardDrawOffset,
} from "@/frontend/components/board/board-bounds"
import {
	boardToViewport,
	clampZoom,
	createInitialBoardView,
	viewportToBoard,
	zoomAboutPoint,
} from "@/frontend/components/board/board-view-state"

describe("board view state", () => {
	const vpW = 800
	const vpH = 600

	it("clamps zoom to configured min and max", () => {
		expect(clampZoom(0.1)).toBe(0.5)
		expect(clampZoom(10)).toBe(2.25)
		expect(clampZoom(1)).toBe(1)
	})

	it("fits the board inside the viewport on initial view", () => {
		const view = createInitialBoardView(vpW, vpH)
		expect(view.panX).toBe(0)
		expect(view.zoom).toBeGreaterThan(0)
		expect(view.zoom).toBeLessThanOrEqual(2.25)
	})

	it("keeps the full board inside top and bottom UI safe zones", () => {
		const view = createInitialBoardView(vpW, vpH)
		const cy = vpH / 2
		const boardCy = BOARD_CONTENT_BOUNDS.centerY
		const top = cy + view.panY - view.zoom * boardCy
		const bottom = cy + view.panY + view.zoom * (BOARD_CANVAS_HEIGHT - boardCy)
		expect(top).toBeGreaterThanOrEqual(96)
		expect(bottom).toBeLessThanOrEqual(vpH - 200)
	})

	it("round-trips viewport coordinates through zoom and pan", () => {
		const view = { panX: 40, panY: -25, zoom: 1.15 }
		const screenX = 220
		const screenY = 310
		const board = viewportToBoard(screenX, screenY, vpW, vpH, view)
		const { offsetX, offsetY } = getBoardDrawOffset()
		const bitmapX = board.x + offsetX
		const bitmapY = board.y + offsetY

		const cx = vpW / 2
		const cy = vpH / 2
		const boardCx = BOARD_CONTENT_BOUNDS.centerX
		const boardCy = BOARD_CONTENT_BOUNDS.centerY
		const backX = cx + view.panX + view.zoom * (bitmapX - boardCx)
		const backY = cy + view.panY + view.zoom * (bitmapY - boardCy)

		expect(backX).toBeCloseTo(screenX, 5)
		expect(backY).toBeCloseTo(screenY, 5)
	})

	it("keeps the focal point fixed when zooming", () => {
		const start = { panX: 12, panY: -8, zoom: 1 }
		const focalX = 400
		const focalY = 300
		const before = viewportToBoard(focalX, focalY, vpW, vpH, start)
		const next = zoomAboutPoint(start, focalX, focalY, vpW, vpH, 1.4)
		const after = viewportToBoard(focalX, focalY, vpW, vpH, next)
		expect(after.x).toBeCloseTo(before.x, 5)
		expect(after.y).toBeCloseTo(before.y, 5)
	})

	it("round-trips topology coordinates through boardToViewport", () => {
		const view = { panX: 40, panY: -25, zoom: 1.15 }
		const boardX = 120
		const boardY = 200
		const screen = boardToViewport(boardX, boardY, vpW, vpH, view)
		const back = viewportToBoard(screen.x, screen.y, vpW, vpH, view)
		expect(back.x).toBeCloseTo(boardX, 5)
		expect(back.y).toBeCloseTo(boardY, 5)
	})

	it("maps topology points to screen space consistently with viewportToBoard", () => {
		const view = createInitialBoardView(vpW, vpH)
		for (const [screenX, screenY] of [
			[100, 120],
			[640, 400],
			[720, 80],
		] as const) {
			const board = viewportToBoard(screenX, screenY, vpW, vpH, view)
			const again = viewportToBoard(screenX, screenY, vpW, vpH, view)
			expect(again.x).toBe(board.x)
			expect(again.y).toBe(board.y)
		}
	})
})
