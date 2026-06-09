import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import { BOARD_CONTENT_BOUNDS, getBoardDrawOffset } from "@/frontend/components/board/board-bounds"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { hexCenter } from "@/shared/game/topology/hexes"

/** Topology hex center → board bitmap coordinates. */
export function hexIdToBitmap(hexId: number): { x: number; y: number } {
	const center = hexCenter(hexId, BOARD_HEX_SIZE)
	const { offsetX, offsetY } = getBoardDrawOffset()
	return { x: center.x + offsetX, y: center.y + offsetY }
}

/** Board bitmap coordinates → viewport screen pixels. */
export function bitmapToScreen(
	bitmapX: number,
	bitmapY: number,
	viewportWidth: number,
	viewportHeight: number,
	view: BoardViewState,
): { x: number; y: number } {
	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY
	return {
		x: cx + view.panX + view.zoom * (bitmapX - boardCx),
		y: cy + view.panY + view.zoom * (bitmapY - boardCy),
	}
}

/** Viewport screen pixels → board bitmap coordinates. */
export function screenToBitmap(
	screenX: number,
	screenY: number,
	viewportWidth: number,
	viewportHeight: number,
	view: BoardViewState,
): { x: number; y: number } {
	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY
	return {
		x: (screenX - cx - view.panX) / view.zoom + boardCx,
		y: (screenY - cy - view.panY) / view.zoom + boardCy,
	}
}

/** DOM element center → board bitmap coordinates (relative to board viewport). */
export function anchorElementToBitmap(
	element: HTMLElement,
	boardViewport: HTMLElement,
	viewportWidth: number,
	viewportHeight: number,
	view: BoardViewState,
): { x: number; y: number } {
	const anchorRect = element.getBoundingClientRect()
	const boardRect = boardViewport.getBoundingClientRect()
	const screenX = anchorRect.left + anchorRect.width / 2 - boardRect.left
	const screenY = anchorRect.top + anchorRect.height / 2 - boardRect.top
	return screenToBitmap(screenX, screenY, viewportWidth, viewportHeight, view)
}
