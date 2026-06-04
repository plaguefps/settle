import {
	boardPx,
	ROAD_HIGHLIGHT_GLOW,
	ROAD_SEGMENT_COVER,
	ROAD_SEGMENT_EXTEND,
	ROAD_SEGMENT_HEIGHT,
} from "@/frontend/components/board/board-layout"
import { EDGE_INTERSECTIONS } from "@/shared/game/topology/hexes"

/** Draws road segment on the board canvas. */
export function drawRoadSegment(
	ctx: CanvasRenderingContext2D,
	edgeId: number,
	offsetX: number,
	offsetY: number,
	positions: { x: number; y: number }[],
	roadImage: HTMLImageElement,
	highlight = false,
	scale = 1,
) {
	const ends = EDGE_INTERSECTIONS[edgeId]
	if (!ends) return
	const [a, b] = ends
	const pa = positions[a]
	const pb = positions[b]
	if (!pa || !pb) return

	const x1 = pa.x + offsetX
	const y1 = pa.y + offsetY
	const x2 = pb.x + offsetX
	const y2 = pb.y + offsetY
	const mx = (x1 + x2) / 2
	const my = (y1 + y2) / 2
	const angle = Math.atan2(y2 - y1, x2 - x1)
	const length = Math.hypot(x2 - x1, y2 - y1)
	const extend = boardPx(ROAD_SEGMENT_EXTEND)
	const drawLength = (length * ROAD_SEGMENT_COVER + extend * 2) * scale
	const height = boardPx(ROAD_SEGMENT_HEIGHT) * scale

	ctx.save()
	ctx.translate(mx, my)
	ctx.rotate(angle)
	if (highlight) {
		ctx.shadowColor = "#fde047"
		ctx.shadowBlur = boardPx(ROAD_HIGHLIGHT_GLOW)
	}
	ctx.drawImage(roadImage, -drawLength / 2, -height / 2, drawLength, height)
	ctx.restore()
}
