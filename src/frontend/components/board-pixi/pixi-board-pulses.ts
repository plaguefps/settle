import { Graphics } from "pixi.js"
import {
	PULSE_RADIUS_MIN,
	PULSE_RADIUS_RANGE,
	PULSE_STROKE_WIDTH,
} from "@/frontend/components/board/board-layout"
import { EDGE_INTERSECTIONS, hexCenter } from "@/shared/game/topology/hexes"

function drawTargetPulse(gfx: Graphics, cx: number, cy: number, phase: number) {
	const t = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2)
	const radius = PULSE_RADIUS_MIN + t * PULSE_RADIUS_RANGE
	const alpha = 0.7 + t * 0.25
	gfx.circle(cx, cy, radius)
	gfx.stroke({ color: 0xbebebe, alpha, width: PULSE_STROKE_WIDTH })
}

/** Draw selectable-target pulses into a Graphics object (cleared by caller). */
export function drawPixiBoardPulses(
	gfx: Graphics,
	hexSize: number,
	offsetX: number,
	offsetY: number,
	positions: { x: number; y: number }[],
	selectableHexes: number[] | undefined,
	selectableEdges: number[] | undefined,
	selectableIntersections: number[] | undefined,
	pulsePhase: number,
) {
	if (selectableHexes) {
		for (const hexId of selectableHexes) {
			const center = hexCenter(hexId, hexSize)
			drawTargetPulse(gfx, center.x + offsetX, center.y + offsetY, pulsePhase)
		}
	}

	if (selectableIntersections) {
		for (const intersectionId of selectableIntersections) {
			const pos = positions[intersectionId]
			if (!pos) continue
			drawTargetPulse(gfx, pos.x + offsetX, pos.y + offsetY, pulsePhase)
		}
	}

	if (!selectableEdges) return

	for (const edgeId of selectableEdges) {
		const ends = EDGE_INTERSECTIONS[edgeId]
		if (!ends) continue
		const [a, b] = ends
		const pa = positions[a]
		const pb = positions[b]
		if (!pa || !pb) continue
		const mx = (pa.x + pb.x) / 2 + offsetX
		const my = (pa.y + pb.y) / 2 + offsetY
		drawTargetPulse(gfx, mx, my, pulsePhase)
	}
}
