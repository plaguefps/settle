import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	BOARD_CONTENT_BOUNDS,
	getBoardDrawOffset,
} from "@/frontend/components/board/board-bounds"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { clampZoom, fitBoardZoom } from "@/frontend/components/board/board-view-state"
import { HEX_COORDS, hexCenter } from "@/shared/game/topology/hexes"

export type AxialCoord = { q: number; r: number }
export type CubeCoord = { q: number; r: number; s: number }
export type PixelPoint = { x: number; y: number }

/** Axial coordinates for a board hex id. */
export function axialForHex(hexId: number): AxialCoord {
	return HEX_COORDS[hexId] ?? { q: 0, r: 0 }
}

/** Cube coordinates derived from axial (q + r + s = 0). */
export function cubeFromAxial({ q, r }: AxialCoord): CubeCoord {
	return { q, r, s: -q - r }
}

/** Axial coordinates from cube. */
export function axialFromCube({ q, r }: CubeCoord): AxialCoord {
	return { q, r }
}

/** Topology-space pixel center for a hex (before board bitmap offset). */
export function hexPixelCenter(hexId: number, hexSize = BOARD_HEX_SIZE): PixelPoint {
	return hexCenter(hexId, hexSize)
}

/** Board bitmap pixel center (includes draw offset for the logical canvas). */
export function hexBitmapCenter(hexId: number, hexSize = BOARD_HEX_SIZE): PixelPoint {
	const { offsetX, offsetY } = getBoardDrawOffset()
	const center = hexCenter(hexId, hexSize)
	return { x: center.x + offsetX, y: center.y + offsetY }
}

/** Vertices for a pointy-top hex in topology space. */
export function hexVertices(
	centerX: number,
	centerY: number,
	hexSize: number,
): [PixelPoint, PixelPoint, PixelPoint, PixelPoint, PixelPoint, PixelPoint] {
	const verts = [] as PixelPoint[]
	for (let corner = 0; corner < 6; corner++) {
		const angle = ((60 * corner - 30) * Math.PI) / 180
		verts.push({
			x: centerX + hexSize * Math.cos(angle),
			y: centerY + hexSize * Math.sin(angle),
		})
	}
	return verts as [PixelPoint, PixelPoint, PixelPoint, PixelPoint, PixelPoint, PixelPoint]
}

/** Fit the board bitmap into a viewport with optional pan/zoom. */
export function fitBoardToViewport(
	viewportWidth: number,
	viewportHeight: number,
	panX = 0,
	panY = 0,
	zoom?: number,
): {
	zoom: number
	offsetX: number
	offsetY: number
	scale: number
} {
	const z = zoom ?? fitBoardZoom(viewportWidth, viewportHeight)
	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY
	return {
		zoom: z,
		scale: z,
		offsetX: cx + panX - z * boardCx,
		offsetY: cy + panY - z * boardCy,
	}
}

/** Viewport pixel → board bitmap coordinates. */
export function viewportToBoardBitmap(
	screenX: number,
	screenY: number,
	viewportWidth: number,
	viewportHeight: number,
	panX: number,
	panY: number,
	zoom: number,
): PixelPoint {
	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY
	return {
		x: (screenX - cx - panX) / zoom + boardCx,
		y: (screenY - cy - panY) / zoom + boardCy,
	}
}

/** Board bitmap → topology coordinates (strip draw offset). */
export function boardBitmapToTopology(bitmapX: number, bitmapY: number): PixelPoint {
	const { offsetX, offsetY } = getBoardDrawOffset()
	return { x: bitmapX - offsetX, y: bitmapY - offsetY }
}

/** Viewport pixel → topology coordinates. */
export function viewportToTopology(
	screenX: number,
	screenY: number,
	viewportWidth: number,
	viewportHeight: number,
	panX: number,
	panY: number,
	zoom: number,
): PixelPoint {
	const bitmap = viewportToBoardBitmap(
		screenX,
		screenY,
		viewportWidth,
		viewportHeight,
		panX,
		panY,
		zoom,
	)
	return boardBitmapToTopology(bitmap.x, bitmap.y)
}

/** Logical board canvas dimensions. */
export const BOARD_BITMAP_WIDTH = BOARD_CANVAS_WIDTH
export const BOARD_BITMAP_HEIGHT = BOARD_CANVAS_HEIGHT

/** Clamp zoom for responsive board fitting. */
export { clampZoom, fitBoardZoom }
