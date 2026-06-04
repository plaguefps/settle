import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	BOARD_CONTENT_BOUNDS,
	getBoardDrawOffset,
} from "@/frontend/components/board/board-bounds"

/** Board zoom min. */
export const BOARD_ZOOM_MIN = 0.5
/** Board zoom max. */
export const BOARD_ZOOM_MAX = 2.25
const FIT_MARGIN = 0.9

/** Board view state. */
export type BoardViewState = {
	panX: number
	panY: number
	zoom: number
}

/** Fit board zoom. */
export function fitBoardZoom(viewportWidth: number, viewportHeight: number): number {
	if (viewportWidth <= 0 || viewportHeight <= 0) return 1
	const scaleX = (viewportWidth / BOARD_CANVAS_WIDTH) * FIT_MARGIN
	const scaleY = (viewportHeight / BOARD_CANVAS_HEIGHT) * FIT_MARGIN
	return clampZoom(Math.min(scaleX, scaleY))
}

/** Clamp zoom. */
export function clampZoom(zoom: number): number {
	return Math.min(BOARD_ZOOM_MAX, Math.max(BOARD_ZOOM_MIN, zoom))
}

/** Create initial board view. */
export function createInitialBoardView(
	viewportWidth: number,
	viewportHeight: number,
): BoardViewState {
	return { panX: 0, panY: 0, zoom: fitBoardZoom(viewportWidth, viewportHeight) }
}

/** Apply viewport pan/zoom; board bitmap center is the transform anchor. */
export function applyBoardViewTransform(
	ctx: CanvasRenderingContext2D,
	viewportWidth: number,
	viewportHeight: number,
	view: BoardViewState,
) {
	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY

	ctx.translate(cx + view.panX, cy + view.panY)
	ctx.scale(view.zoom, view.zoom)
	ctx.translate(-boardCx, -boardCy)
}

/** Viewport canvas pixel → topology coordinates. */
export function viewportToBoard(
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
	const { offsetX, offsetY } = getBoardDrawOffset()

	const bitmapX = (screenX - cx - view.panX) / view.zoom + boardCx
	const bitmapY = (screenY - cy - view.panY) / view.zoom + boardCy
	return { x: bitmapX - offsetX, y: bitmapY - offsetY }
}

/** Zoom about a screen point (e.g. cursor). */
export function zoomAboutPoint(
	view: BoardViewState,
	screenX: number,
	screenY: number,
	viewportWidth: number,
	viewportHeight: number,
	nextZoom: number,
): BoardViewState {
	const z0 = view.zoom
	const z1 = clampZoom(nextZoom)
	if (z0 === z1) return view

	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY

	const bitmapX = (screenX - cx - view.panX) / z0 + boardCx
	const bitmapY = (screenY - cy - view.panY) / z0 + boardCy

	const panX = screenX - cx - z1 * (bitmapX - boardCx)
	const panY = screenY - cy - z1 * (bitmapY - boardCy)

	return { panX, panY, zoom: z1 }
}
