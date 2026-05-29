import { boardPx, BOARD_HEX_SIZE } from "@/components/board/board-layout"
import { computePortPlacement } from "@/game/board/port-placement"
import { hexCenter, HEX_COUNT, intersectionPositions } from "@/game/topology/hexes"
import { PORT_SLOTS } from "@/game/topology/port-slots"

/** Extra pad inside the logical canvas so coast ports and hex corners are not clipped. */
export const BOARD_VIEW_PAD_AT_BASE = 56

const PORT_SIGN_AT_BASE = 14

function measureBoardExtents(hexSize: number) {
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
		const signR = boardPx(PORT_SIGN_AT_BASE) * p.scale * 1.35
		include(p.leftX, p.leftY, signR * 0.4)
		include(p.rightX, p.rightY, signR * 0.4)
		include(p.boatX, p.boatY, signR)
		const ix = -Math.cos(p.waterAngleRad)
		const iy = -Math.sin(p.waterAngleRad)
		include(p.boatX + ix * signR, p.boatY + iy * signR, signR)
	}

	const pad = boardPx(BOARD_VIEW_PAD_AT_BASE)
	return {
		width: Math.ceil(maxX - minX + pad * 2),
		height: Math.ceil(maxY - minY + pad * 2),
	}
}

const defaultExtents = measureBoardExtents(BOARD_HEX_SIZE)

/** Logical canvas size fitted to island + ports at {@link BOARD_HEX_SIZE}. */
export const BOARD_CANVAS_WIDTH = defaultExtents.width
export const BOARD_CANVAS_HEIGHT = defaultExtents.height
