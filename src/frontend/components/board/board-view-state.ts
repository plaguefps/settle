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
const FIT_MARGIN = 0.98
/** Safe zone below floating player chips (full-screen board). */
const TOP_UI_MARGIN = 96
/** Safe zone above the floating bottom dock (resources, build actions, trade). */
const BOTTOM_MARGIN = 200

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

function clampFitZoom(zoom: number): number {
	return Math.min(BOARD_ZOOM_MAX, zoom)
}

/** Create initial board view fitted inside floating UI safe zones. */
export function createInitialBoardView(
	viewportWidth: number,
	viewportHeight: number,
): BoardViewState {
	const safeHeight = Math.max(1, viewportHeight - TOP_UI_MARGIN - BOTTOM_MARGIN)
	const heightZoom = clampFitZoom((safeHeight / BOARD_CANVAS_HEIGHT) * FIT_MARGIN)
	const widthZoom = clampFitZoom((viewportWidth / BOARD_CANVAS_WIDTH) * FIT_MARGIN)
	const zoom = Math.min(heightZoom, widthZoom)

	const cy = viewportHeight / 2
	const safeMidY = (TOP_UI_MARGIN + viewportHeight - BOTTOM_MARGIN) / 2
	const panY = safeMidY - cy

	return { panX: 0, panY, zoom }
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

/** Topology coordinates → viewport-local pixel position. */
export function boardToViewport(
	boardX: number,
	boardY: number,
	viewportWidth: number,
	viewportHeight: number,
	view: BoardViewState,
): { x: number; y: number } {
	const { offsetX, offsetY } = getBoardDrawOffset()
	const bitmapX = boardX + offsetX
	const bitmapY = boardY + offsetY
	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY
	return {
		x: cx + view.panX + view.zoom * (bitmapX - boardCx),
		y: cy + view.panY + view.zoom * (bitmapY - boardCy),
	}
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
