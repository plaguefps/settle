import {
	EDGE_PICK_DISTANCE,
	EDGE_PICK_ENDPOINT_MARGIN,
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

/** A resolved board placement hit target. */
export type PlacementPick =
	| { kind: "hex"; id: number }
	| { kind: "edge"; id: number }
	| { kind: "intersection"; id: number }

const PICK_TIE_EPSILON = 0.5

/** Picks the closest selectable placement target; intersections win ties over edges. */
export function pickPlacementTarget(
	x: number,
	y: number,
	hexSize: number,
	positions: { x: number; y: number }[],
	selectableHexes: number[] | undefined,
	selectableEdges: number[] | undefined,
	selectableIntersections: number[] | undefined,
): PlacementPick | null {
	let bestPick: PlacementPick | null = null
	let bestDistance = Number.POSITIVE_INFINITY

	const consider = (pick: PlacementPick, distance: number, maxDistance: number) => {
		if (distance > maxDistance) return
		if (
			!bestPick ||
			distance < bestDistance - PICK_TIE_EPSILON ||
			(pick.kind === "intersection" &&
				bestPick.kind === "edge" &&
				distance <= bestDistance + PICK_TIE_EPSILON)
		) {
			bestPick = pick
			bestDistance = distance
		}
	}

	if (selectableHexes?.length) {
		for (const hexId of selectableHexes) {
			const center = hexCenter(hexId, hexSize)
			consider({ kind: "hex", id: hexId }, Math.hypot(center.x - x, center.y - y), HEX_PICK_RADIUS)
		}
	}

	if (selectableEdges?.length) {
		for (const edgeId of selectableEdges) {
			const distance = distanceToPickableEdge(x, y, positions, edgeId)
			if (distance === null) continue
			consider({ kind: "edge", id: edgeId }, distance, EDGE_PICK_DISTANCE)
		}
	}

	if (selectableIntersections?.length) {
		for (const intersectionId of selectableIntersections) {
			if (!isPlayableIntersection(intersectionId, INTERSECTION_HEXES)) continue
			const pos = positions[intersectionId]
			if (!pos) continue
			consider(
				{ kind: "intersection", id: intersectionId },
				Math.hypot(pos.x - x, pos.y - y),
				INTERSECTION_PICK_DISTANCE,
			)
		}
	}

	return bestPick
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
		const distance = distanceToPickableEdge(x, y, positions, edgeId)
		if (distance === null || distance >= closestDist) continue
		closestDist = distance
		closestEdge = edgeId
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
	return (
		pickPlacementTarget(
			x,
			y,
			hexSize,
			positions,
			selectableHexes,
			selectableEdges,
			selectableIntersections,
		) !== null
	)
}

function distanceToPickableEdge(
	x: number,
	y: number,
	positions: { x: number; y: number }[],
	edgeId: number,
): number | null {
	const ends = EDGE_INTERSECTIONS[edgeId]
	if (!ends) return null
	const [a, b] = ends
	const pa = positions[a]
	const pb = positions[b]
	if (!pa || !pb) return null

	const dx = pb.x - pa.x
	const dy = pb.y - pa.y
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return null

	const along = ((x - pa.x) * dx + (y - pa.y) * dy) / lenSq
	if (along < EDGE_PICK_ENDPOINT_MARGIN || along > 1 - EDGE_PICK_ENDPOINT_MARGIN) {
		return null
	}

	const projX = pa.x + along * dx
	const projY = pa.y + along * dy
	return Math.hypot(x - projX, y - projY)
}
