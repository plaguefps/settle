/** Standard 19-hex Catan island (3-4-5-4-3 rows). */
export const HEX_COUNT = 19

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

export const SPIRAL_HEX_ORDER: readonly number[] = [
	0, 1, 2, 6, 11, 15, 18, 17, 16, 12, 7, 3, 4, 5, 10, 14, 13, 9, 8,
]

export const STANDARD_NUMBER_SEQUENCE: readonly number[] = [
	5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11,
]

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
	{ q: -1, r: 1 },
	{ q: 0, r: 1 },
	{ q: 1, r: 1 },
	{ q: 2, r: 1 },
	{ q: 0, r: 2 },
	{ q: 1, r: 2 },
	{ q: 2, r: 2 },
]

export function hexCenter(hexId: number, hexSize: number): { x: number; y: number } {
	const { q, r } = HEX_COORDS[hexId]!
	return {
		x: hexSize * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r),
		y: hexSize * ((3 / 2) * r),
	}
}

function buildTopology() {
	const hexSize = 1
	const cornerKey = (x: number, y: number) => `${x.toFixed(4)},${y.toFixed(4)}`
	const cornerMap = new Map<string, number>()
	const intersectionHexes: number[][] = []
	const intersectionPositions: { x: number; y: number }[] = []

	const getOrCreateCorner = (x: number, y: number, hexId: number) => {
		const key = cornerKey(x, y)
		let id = cornerMap.get(key)
		if (id === undefined) {
			id = intersectionHexes.length
			cornerMap.set(key, id)
			intersectionHexes.push([hexId])
			intersectionPositions.push({ x, y })
		} else if (!intersectionHexes[id]!.includes(hexId)) {
			intersectionHexes[id]!.push(hexId)
		}
		return id
	}

	for (let hexId = 0; hexId < HEX_COUNT; hexId++) {
		const center = hexCenter(hexId, hexSize)
		for (let i = 0; i < 6; i++) {
			const angle = ((60 * i - 30) * Math.PI) / 180
			const x = center.x + hexSize * Math.cos(angle)
			const y = center.y + hexSize * Math.sin(angle)
			getOrCreateCorner(x, y, hexId)
		}
	}

	const edgeSet = new Set<string>()
	const edgeIntersections: [number, number][] = []
	const intersectionEdges: number[][] = Array.from({ length: intersectionHexes.length }, () => [])

	const addEdge = (a: number, b: number) => {
		const key = a < b ? `${a}:${b}` : `${b}:${a}`
		if (edgeSet.has(key)) return
		edgeSet.add(key)
		const edgeId = edgeIntersections.length
		edgeIntersections.push([a, b])
		intersectionEdges[a]!.push(edgeId)
		intersectionEdges[b]!.push(edgeId)
	}

	for (let hexId = 0; hexId < HEX_COUNT; hexId++) {
		const corners: number[] = []
		const center = hexCenter(hexId, hexSize)
		for (let i = 0; i < 6; i++) {
			const angle = ((60 * i - 30) * Math.PI) / 180
			const x = center.x + hexSize * Math.cos(angle)
			const y = center.y + hexSize * Math.sin(angle)
			corners.push(cornerMap.get(cornerKey(x, y))!)
		}
		for (let i = 0; i < 6; i++) {
			addEdge(corners[i]!, corners[(i + 1) % 6]!)
		}
	}

	const intersectionNeighbors = intersectionHexes.map((_, i) => {
		const set = new Set<number>()
		for (const e of intersectionEdges[i] ?? []) {
			const [a, b] = edgeIntersections[e]!
			set.add(a === i ? b : a)
		}
		return [...set]
	})

	const coastalIntersections = intersectionHexes
		.map((hexes, i) => (hexes.length <= 2 ? i : -1))
		.filter((i) => i >= 0)

	const portIntersections = coastalIntersections.slice(0, 9)

	return {
		intersectionCount: intersectionHexes.length,
		edgeCount: edgeIntersections.length,
		intersectionHexes,
		intersectionNeighbors,
		intersectionEdges,
		edgeIntersections,
		coastalIntersections,
		portIntersections,
		intersectionPositions,
	}
}

const topo = buildTopology()

export const INTERSECTION_COUNT = topo.intersectionCount
export const EDGE_COUNT = topo.edgeCount
export const PORT_COUNT = 9
export const PORT_INTERSECTIONS = topo.portIntersections
export const INTERSECTION_HEXES = topo.intersectionHexes
export const INTERSECTION_NEIGHBORS = topo.intersectionNeighbors
export const INTERSECTION_EDGES = topo.intersectionEdges
export const EDGE_INTERSECTIONS = topo.edgeIntersections
export const COASTAL_INTERSECTIONS = topo.coastalIntersections
export const INTERSECTION_POSITIONS = topo.intersectionPositions

export function intersectionPositions(hexSize: number): { x: number; y: number }[] {
	const scale = hexSize
	return INTERSECTION_POSITIONS.map((p) => ({ x: p.x * scale, y: p.y * scale }))
}

export function areHexesAdjacent(a: number, b: number): boolean {
	return HEX_NEIGHBORS[a]!.includes(b)
}
