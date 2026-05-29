import { BOARD_CANVAS_WIDTH } from "@/components/board/board-bounds"
import {
	EDGE_PICK_DISTANCE,
	HEX_PICK_RADIUS,
	INTERSECTION_PICK_DISTANCE,
} from "@/components/board/board-layout"
import {
	EDGE_INTERSECTIONS,
	hexCenter,
	INTERSECTION_COUNT,
	INTERSECTION_HEXES,
	isPlayableIntersection,
} from "@/game/topology/hexes"

export function canvasPointFromClick(
	canvas: HTMLCanvasElement,
	clientX: number,
	clientY: number,
): { x: number; y: number } {
	const rect = canvas.getBoundingClientRect()
	const scaleX = canvas.width / rect.width
	const scaleY = canvas.height / rect.height
	const dpr = canvas.width / BOARD_CANVAS_WIDTH
	return {
		x: ((clientX - rect.left) * scaleX - canvas.width / 2) / dpr,
		y: ((clientY - rect.top) * scaleY - canvas.height / 2) / dpr,
	}
}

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

export function allIntersectionIds(): number[] {
	return Array.from({ length: INTERSECTION_COUNT }, (_, intersectionId) => intersectionId)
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
