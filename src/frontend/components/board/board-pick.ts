import {
	EDGE_PICK_DISTANCE,
	HEX_PICK_RADIUS,
	INTERSECTION_PICK_DISTANCE,
} from "@/frontend/components/board/board-layout"
import {
	EDGE_INTERSECTIONS,
	hexCenter,
	INTERSECTION_COUNT,
	INTERSECTION_HEXES,
	isPlayableIntersection,
} from "@/shared/game/topology/hexes"

/** Client coords → viewport element pixels (CSS layout space). */
export function viewportPointFromElement(
	element: HTMLElement,
	clientX: number,
	clientY: number,
): { x: number; y: number } {
	const rect = element.getBoundingClientRect()
	return { x: clientX - rect.left, y: clientY - rect.top }
}

/** Client coords → viewport canvas pixels (logical, not backing-store). */
export function viewportPointFromClient(
	canvas: HTMLCanvasElement,
	clientX: number,
	clientY: number,
	viewportWidth: number,
): { x: number; y: number } {
	const rect = canvas.getBoundingClientRect()
	const scale = canvas.width / rect.width
	const sx = (clientX - rect.left) * scale
	const sy = (clientY - rect.top) * scale
	const dpr = viewportWidth > 0 ? canvas.width / viewportWidth : 1
	return { x: sx / dpr, y: sy / dpr }
}

/** Selects hex. */
export function pickHex(x: number, y: number, hexSize: number, selectableHexes: number[]): number {
	let closestHex = -1
	let closestDist = HEX_PICK_RADIUS
	for (const hexId of selectableHexes) {
		const center = hexCenter(hexId, hexSize)
		const d = Math.hypot(center.x - x, center.y - y)
		if (d < closestDist) {
			closestDist = d
			closestHex = hexId
		}
	}
	return closestHex
}

/** Selects edge. */
export function pickEdge(
	x: number,
	y: number,
	positions: { x: number; y: number }[],
	edgeIds: number[],
): number {
	let closestEdge = -1
	let closestDist = EDGE_PICK_DISTANCE
	for (const edgeId of edgeIds) {
		const ends = EDGE_INTERSECTIONS[edgeId]
		if (!ends) continue
		const [a, b] = ends
		const pa = positions[a]
		const pb = positions[b]
		if (!pa || !pb) continue
		const d = distanceToSegment(x, y, pa.x, pa.y, pb.x, pb.y)
		if (d < closestDist) {
			closestDist = d
			closestEdge = edgeId
		}
	}
	return closestEdge
}

/** Selects intersection. */
export function pickIntersection(
	x: number,
	y: number,
	positions: { x: number; y: number }[],
	candidates: number[],
): number {
	let closestInt = -1
	let closestDist = INTERSECTION_PICK_DISTANCE
	for (const intersectionId of candidates) {
		if (!isPlayableIntersection(intersectionId, INTERSECTION_HEXES)) continue
		const pos = positions[intersectionId]
		if (!pos) continue
		const d = Math.hypot(pos.x - x, pos.y - y)
		if (d < closestDist) {
			closestDist = d
			closestInt = intersectionId
		}
	}
	return closestInt
}

/** All intersection ids. */
export function allIntersectionIds(): number[] {
	return Array.from({ length: INTERSECTION_COUNT }, (_, intersectionId) => intersectionId)
}

/** True when the board point is over a selectable placement target (pulse highlight). */
export function isOverPlacementTarget(
	x: number,
	y: number,
	hexSize: number,
	positions: { x: number; y: number }[],
	selectableHexes: number[] | undefined,
	selectableEdges: number[] | undefined,
	selectableIntersections: number[] | undefined,
): boolean {
	if (selectableHexes?.length && pickHex(x, y, hexSize, selectableHexes) >= 0) return true
	if (selectableEdges?.length && pickEdge(x, y, positions, selectableEdges) >= 0) return true
	if (
		selectableIntersections?.length &&
		pickIntersection(x, y, positions, selectableIntersections) >= 0
	) {
		return true
	}
	return false
}

function distanceToSegment(
	px: number,
	py: number,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): number {
	const dx = x2 - x1
	const dy = y2 - y1
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return Math.hypot(px - x1, py - y1)
	const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
	const projX = x1 + t * dx
	const projY = y1 + t * dy
	return Math.hypot(px - projX, py - projY)
}
