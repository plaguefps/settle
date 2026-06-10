import { scalePx } from "@/shared/game/board/pixel-scale"
import { PORT_SCALE_MAX, PORT_SCALE_MIN } from "@/shared/game/board/port-scale"

/** Coast midpoint → boat center at {@link BASE_HEX_SIZE} (see pixel-scale). */
const PORT_BOAT_OFFSET_AT_BASE = 22

/** Port placement. */
export type PortPlacement = {
	/** Shore vertex on the left when viewed from the water. */
	leftX: number
	leftY: number
	/** Shore vertex on the right when viewed from the water (SVG +x dock). */
	rightX: number
	rightY: number
	boatX: number
	boatY: number
	scale: number
	/** Radians from coast midpoint toward open water (outward normal). */
	waterAngleRad: number
}

/**
 * Harbor orientation: +x runs left→right along the shore, +y points inland.
 * Docks run from each vertex into the water toward the boat.
 */
export function computePortPlacement(
	intersectionIds: readonly [number, number],
	positions: readonly { x: number; y: number }[],
	hexSize: number,
	boatOffset = scalePx(hexSize, PORT_BOAT_OFFSET_AT_BASE),
): PortPlacement | null {
	let [idA, idB] = intersectionIds
	let posA = positions[idA]
	let posB = positions[idB]
	if (!posA || !posB) return null

	const mx = (posA.x + posB.x) / 2
	const my = (posA.y + posB.y) / 2
	let dx = posB.x - posA.x
	let dy = posB.y - posA.y
	const span = Math.hypot(dx, dy)
	if (span < 1e-6) return null

	let ox = -dy
	let oy = dx
	if (ox * mx + oy * my < 0) {
		ox = -ox
		oy = -oy
	}
	const oLen = Math.hypot(ox, oy) || 1
	ox /= oLen
	oy /= oLen

	const crossOut = (px: number, py: number) => ox * py - oy * px
	if (crossOut(posA.x - mx, posA.y - my) > crossOut(posB.x - mx, posB.y - my)) {
		;[idA, idB] = [idB, idA]
		posA = positions[idA]!
		posB = positions[idB]!
		dx = posB.x - posA.x
		dy = posB.y - posA.y
	}

	const scale = Math.min(PORT_SCALE_MAX, Math.max(PORT_SCALE_MIN, span / (hexSize * 1.05)))
	const offset = boatOffset * scale

	return {
		leftX: posA.x,
		leftY: posA.y,
		rightX: posB.x,
		rightY: posB.y,
		boatX: mx + ox * offset,
		boatY: my + oy * offset,
		scale,
		waterAngleRad: Math.atan2(oy, ox),
	}
}
