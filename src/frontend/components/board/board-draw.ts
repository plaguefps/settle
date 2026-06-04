import { type PlacementScaleMap } from "@/frontend/components/board/board-layers"
import {
	PULSE_RADIUS_MIN,
	PULSE_RADIUS_RANGE,
	PULSE_STROKE_WIDTH,
} from "@/frontend/components/board/board-layout"
import { EDGE_INTERSECTIONS, hexCenter } from "@/shared/game/topology/hexes"

export type {
	BoardPieceImages,
	BoardRenderAssets,
	BoardRenderParams,
} from "@/frontend/components/board/board-draw-types"

/** Draws board pulses on the board canvas. */
export function drawBoardPulses(
	ctx: CanvasRenderingContext2D,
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
			drawTargetPulse(ctx, center.x + offsetX, center.y + offsetY, pulsePhase)
		}
	}

	if (selectableIntersections) {
		for (const intersectionId of selectableIntersections) {
			const pos = positions[intersectionId]
			if (!pos) continue
			drawTargetPulse(ctx, pos.x + offsetX, pos.y + offsetY, pulsePhase)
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
		drawTargetPulse(ctx, mx, my, pulsePhase)
	}
}

function drawTargetPulse(ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number) {
	const t = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2)
	const radius = PULSE_RADIUS_MIN + t * PULSE_RADIUS_RANGE
	const alpha = 0.35 + t * 0.55
	ctx.strokeStyle = `rgba(251, 191, 36, ${alpha})`
	ctx.lineWidth = PULSE_STROKE_WIDTH
	ctx.beginPath()
	ctx.arc(cx, cy, radius, 0, Math.PI * 2)
	ctx.stroke()
}

/** Ease-out-back overshoots past 1; never return 0 or the canvas overlay is invisible. */
export const PLACEMENT_POP_MIN_VISIBLE_SCALE = 0.12

/** Ease-out-back for placement pop (0→1). */
export function placementPopScale(elapsedMs: number, durationMs = 320): number {
	const t = Math.min(1, elapsedMs / durationMs)
	const c1 = 1.70158
	const c3 = c1 + 1
	const raw = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
	return Math.max(PLACEMENT_POP_MIN_VISIBLE_SCALE, raw)
}

export type { PlacementScaleMap }
