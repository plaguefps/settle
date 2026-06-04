import { boardPx, BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	PORT_BOUNDS_SHORE_PAD_FRAC,
	portBoundsSignRadius,
} from "@/frontend/components/board/port-layout"
import { computePortPlacement } from "@/shared/game/board/port-placement"
import { hexCenter, HEX_COUNT, intersectionPositions } from "@/shared/game/topology/hexes"
import { PORT_SLOTS } from "@/shared/game/topology/port-slots"

/** Extra pad inside the logical board bitmap so coast ports are not clipped. */
export const BOARD_VIEW_PAD_AT_BASE = 56

/** Board content bounds. */
export type BoardContentBounds = {
	minX: number
	minY: number
	maxX: number
	maxY: number
	width: number
	height: number
	/** Maps topology (0,0) to this pixel in the board bitmap (not necessarily the center). */
	centerX: number
	centerY: number
}

function measureBoardContentBounds(hexSize: number): BoardContentBounds {
	let minX = Infinity
	let maxX = -Infinity
	let minY = Infinity
	let maxY = -Infinity

	const include = (x: number, y: number, pad: number) => {
		minX = Math.min(minX, x - pad)
		maxX = Math.max(maxX, x + pad)
		minY = Math.min(minY, y - pad)
		maxY = Math.max(maxY, y + pad)
	}

	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		include(center.x, center.y, hexSize * 1.02)
	}

	const positions = intersectionPositions(hexSize)
	for (const slot of PORT_SLOTS) {
		const p = computePortPlacement(slot.intersectionIds, positions, hexSize)
		if (!p) continue
		const signR = portBoundsSignRadius(p.scale)
		include(p.leftX, p.leftY, signR * PORT_BOUNDS_SHORE_PAD_FRAC)
		include(p.rightX, p.rightY, signR * PORT_BOUNDS_SHORE_PAD_FRAC)
		include(p.boatX, p.boatY, signR)
		const ix = -Math.cos(p.waterAngleRad)
		const iy = -Math.sin(p.waterAngleRad)
		include(p.boatX + ix * signR, p.boatY + iy * signR, signR)
	}

	const pad = boardPx(BOARD_VIEW_PAD_AT_BASE)
	const width = Math.ceil(maxX - minX + pad * 2)
	const height = Math.ceil(maxY - minY + pad * 2)

	return {
		minX,
		minY,
		maxX,
		maxY,
		width,
		height,
		centerX: width / 2,
		centerY: height / 2,
	}
}

/** Board content bounds. */
export const BOARD_CONTENT_BOUNDS = measureBoardContentBounds(BOARD_HEX_SIZE)

/** Logical board bitmap size (island + ports + pad). */
export const BOARD_CANVAS_WIDTH = BOARD_CONTENT_BOUNDS.width
/** Board canvas height. */
export const BOARD_CANVAS_HEIGHT = BOARD_CONTENT_BOUNDS.height

const pad = boardPx(BOARD_VIEW_PAD_AT_BASE)

/** Pixel offset so all topology coordinates land inside the board bitmap. */
export function getBoardDrawOffset(): { offsetX: number; offsetY: number } {
	return {
		offsetX: pad - BOARD_CONTENT_BOUNDS.minX,
		offsetY: pad - BOARD_CONTENT_BOUNDS.minY,
	}
}
