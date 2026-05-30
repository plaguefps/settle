import { PORT_SLOT_COUNT, PORT_SLOTS } from "./port-slots"

/** Standard 19-hex Catan island (3-4-5-4-3 rows). */
export const HEX_COUNT = 19

/** Hex neighbors. */
export const HEX_NEIGHBORS: readonly (readonly number[])[] = [
	[1, 3, 4],
	[0, 2, 4, 5],
	[1, 5, 6],
	[0, 4, 7, 8],
	[0, 1, 3, 5, 8, 9],
	[1, 2, 4, 6, 9, 10],
	[2, 5, 10, 11],
	[3, 8, 12],
	[3, 4, 7, 9, 12, 13],
	[4, 5, 8, 10, 13, 14],
	[5, 6, 9, 11, 14, 15],
	[6, 10, 15],
	[7, 8, 13, 16],
	[8, 9, 12, 14, 16, 17],
	[9, 10, 13, 15, 17, 18],
	[10, 11, 14, 18],
	[12, 13, 17],
	[13, 14, 16, 18],
	[14, 15, 17],
]

/** Standard number sequence. */
export const STANDARD_NUMBER_SEQUENCE: readonly number[] = [
	5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11,
]

/** Hex coords. */
export const HEX_COORDS: readonly { q: number; r: number }[] = [
	{ q: 0, r: -2 },
	{ q: 1, r: -2 },
	{ q: 2, r: -2 },
	{ q: -1, r: -1 },
	{ q: 0, r: -1 },
	{ q: 1, r: -1 },
	{ q: 2, r: -1 },
	{ q: -2, r: 0 },
	{ q: -1, r: 0 },
	{ q: 0, r: 0 },
	{ q: 1, r: 0 },
	{ q: 2, r: 0 },
	{ q: -2, r: 1 },
	{ q: -1, r: 1 },
	{ q: 0, r: 1 },
	{ q: 1, r: 1 },
	{ q: -2, r: 2 },
	{ q: -1, r: 2 },
	{ q: 0, r: 2 },
]

/**
 * @param hexId - Index of the hex in {@link HEX_COORDS}.
 * @param hexSize - Pixel radius of each hex (center to corner).
 */
export function hexCenter(hexId: number, hexSize: number): { x: number; y: number } {
	const { q, r } = HEX_COORDS[hexId]!
	return {
		x: hexSize * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r),
		y: hexSize * ((3 / 2) * r),
	}
}

/**
 * @param hexId - Hex used to anchor the corner position.
 * @param corner - Corner index `0–5` clockwise from the northeast (pointy-top).
 * @param hexSize - Pixel radius of each hex (center to corner).
 */
function cornerPosition(hexId: number, corner: number, hexSize: number): { x: number; y: number } {
	const center = hexCenter(hexId, hexSize)
	const angle = ((60 * corner - 30) * Math.PI) / 180
	return {
		x: center.x + hexSize * Math.cos(angle),
		y: center.y + hexSize * Math.sin(angle),
	}
}

/**
 * Coastal water tip: touches only one land hex (a perimeter "edge" hex) and is not
 * a corner where two edge hexes meet.
 *
 * @param intersectionId - Intersection index in the board topology.
 * @param intersectionHexes - Per-intersection list of adjacent hex ids.
 */
export function isWaterTipIntersection(
	intersectionId: number,
	intersectionHexes: number[][],
): boolean {
	return (intersectionHexes[intersectionId]?.length ?? 0) < 2
}

/**
 * Valid settlement vertex: any corner of a land hex, including coastal water tips.
 *
 * @param intersectionId - Intersection index in the board topology.
 * @param intersectionHexes - Per-intersection list of adjacent hex ids.
 */
export function isPlayableIntersection(
	intersectionId: number,
	intersectionHexes: number[][],
): boolean {
	return (intersectionHexes[intersectionId]?.length ?? 0) >= 1
}

function snapCoord(value: number): number {
	const rounded = Math.round(value * 1e6) / 1e6
	return Math.abs(rounded) < 1e-9 ? 0 : rounded
}

function positionKey(x: number, y: number): string {
	return `${snapCoord(x).toFixed(6)},${snapCoord(y).toFixed(6)}`
}

function buildTopology() {
	const hexSize = 1
	const cornerMap = new Map<string, number>()
	const intersectionHexes: number[][] = []
	const intersectionPositions: { x: number; y: number }[] = []

	const getOrCreateCorner = (hexId: number, corner: number) => {
		const pos = cornerPosition(hexId, corner, hexSize)
		const key = positionKey(pos.x, pos.y)
		let id = cornerMap.get(key)
		if (id === undefined) {
			id = intersectionHexes.length
			cornerMap.set(key, id)
			intersectionHexes.push([])
			intersectionPositions.push(pos)
		}
		const hexes = intersectionHexes[id]!
		if (!hexes.includes(hexId)) {
			hexes.push(hexId)
			hexes.sort((a, b) => a - b)
		}
		return id
	}

	const touchesLand = (intersectionId: number) =>
		(intersectionHexes[intersectionId]?.length ?? 0) >= 1

	const edgeSet = new Set<string>()
	const edgeIntersections: [number, number][] = []
	const intersectionEdges: number[][] = []

	/** Hex side between consecutive corners; water-tip corners are valid road endpoints. */
	const addPerimeterEdge = (intersectionA: number, intersectionB: number) => {
		if (intersectionA === intersectionB) return
		if (!touchesLand(intersectionA) || !touchesLand(intersectionB)) return
		const key =
			intersectionA < intersectionB
				? `${intersectionA}:${intersectionB}`
				: `${intersectionB}:${intersectionA}`
		if (edgeSet.has(key)) return
		edgeSet.add(key)
		const edgeId = edgeIntersections.length
		edgeIntersections.push([intersectionA, intersectionB])
		if (!intersectionEdges[intersectionA]) intersectionEdges[intersectionA] = []
		if (!intersectionEdges[intersectionB]) intersectionEdges[intersectionB] = []
		intersectionEdges[intersectionA]!.push(edgeId)
		intersectionEdges[intersectionB]!.push(edgeId)
	}

	const hexCorners: number[][] = []

	for (let hexId = 0; hexId < HEX_COUNT; hexId++) {
		const corners = Array.from({ length: 6 }, (_, cornerIndex) =>
			getOrCreateCorner(hexId, cornerIndex),
		)
		hexCorners.push(corners)
	}

	// After all hex corners are merged, add every hex side (no shortcuts across faces).
	for (const corners of hexCorners) {
		for (let cornerIndex = 0; cornerIndex < 6; cornerIndex++) {
			const intersectionA = corners[cornerIndex]!
			const intersectionB = corners[(cornerIndex + 1) % 6]!
			addPerimeterEdge(intersectionA, intersectionB)
		}
	}

	for (let intersectionId = 0; intersectionId < intersectionHexes.length; intersectionId++) {
		if (!intersectionEdges[intersectionId]) intersectionEdges[intersectionId] = []
	}

	const intersectionNeighbors = intersectionHexes.map((_, intersectionId) => {
		const set = new Set<number>()
		for (const edgeId of intersectionEdges[intersectionId] ?? []) {
			const [intersectionA, intersectionB] = edgeIntersections[edgeId]!
			set.add(intersectionA === intersectionId ? intersectionB : intersectionA)
		}
		return [...set]
	})

	const coastalIntersections = intersectionHexes
		.map((hexes, intersectionId) => (hexes.length === 2 ? intersectionId : -1))
		.filter(intersectionId => intersectionId >= 0)

	const waterTipIntersections = intersectionHexes
		.map((hexes, intersectionId) => (hexes.length < 2 ? intersectionId : -1))
		.filter(intersectionId => intersectionId >= 0)

	return {
		intersectionCount: intersectionHexes.length,
		edgeCount: edgeIntersections.length,
		intersectionHexes,
		intersectionNeighbors,
		intersectionEdges,
		edgeIntersections,
		coastalIntersections,
		waterTipIntersections,
		intersectionPositions,
	}
}

const topo = buildTopology()

/** Intersection count. */
export const INTERSECTION_COUNT = topo.intersectionCount
/** Edge count. */
export const EDGE_COUNT = topo.edgeCount
export { PORT_SLOTS, PORT_SLOT_COUNT }
/** Port count. */
export const PORT_COUNT = PORT_SLOT_COUNT
/** Intersection hexes. */
export const INTERSECTION_HEXES = topo.intersectionHexes
/** Intersection neighbors. */
export const INTERSECTION_NEIGHBORS = topo.intersectionNeighbors
/** Intersection edges. */
export const INTERSECTION_EDGES = topo.intersectionEdges
/** Edge intersections. */
export const EDGE_INTERSECTIONS = topo.edgeIntersections
/** Coastal intersections. */
export const COASTAL_INTERSECTIONS = topo.coastalIntersections
/** Water tip intersections. */
export const WATER_TIP_INTERSECTIONS = topo.waterTipIntersections
/** Intersection positions. */
export const INTERSECTION_POSITIONS = topo.intersectionPositions

/**
 * @param hexSize - Pixel radius of each hex (center to corner).
 */
export function intersectionPositions(hexSize: number): { x: number; y: number }[] {
	const scale = hexSize
	return INTERSECTION_POSITIONS.map(position => ({
		x: position.x * scale,
		y: position.y * scale,
	}))
}

/**
 * @param hexA - First hex id.
 * @param hexB - Second hex id.
 */
export function areHexesAdjacent(hexA: number, hexB: number): boolean {
	return HEX_NEIGHBORS[hexA]!.includes(hexB)
}
