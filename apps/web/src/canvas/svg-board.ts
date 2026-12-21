import type { Pieces } from "./board-renderer"
import type { Artwork } from "./terrain-art"
import type { Board, EdgeId, VertexId } from "@settle/game-model"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Array, Match, Option, Order, Record } from "effect"
import { cn } from "../cn"
import { pieceColors, robberArtwork } from "./art"
import { boardSize, hexCenter, projectLattice as project } from "./board-geometry"
import { pieceArtwork, type PieceKind } from "./piece-art"
import { terrainArtwork, terrainPoints, type Terrain } from "./terrain"

const terrains: readonly Terrain[] = ["forest", "pasture", "fields", "hills", "mountains", "desert"]

const pieceKinds: readonly PieceKind[] = ["road", "settlement", "city"]

const seatColorEntries = Record.toEntries(pieceColors)

const terrainClipId = "terrain-hex-clip"

const viewBox = `${-boardSize.width / 2} ${-boardSize.height / 2} ${boardSize.width} ${boardSize.height}`

const vertex = (board: Board, id: VertexId) =>
	// Generated edge endpoints reference board vertices; absence means corrupt topology.
	project(Option.getOrThrow(Array.findFirst(board.vertices, item => item.id === id)).point)

const edge = (board: Board, id: EdgeId) =>
	// Generated coast, port, and road IDs reference board edges; absence means corrupt topology.
	Option.getOrThrow(Array.findFirst(board.edges, item => item.id === id))

const edgePoints = (board: Board, id: EdgeId) => {
	const [a, b] = edge(board, id).vertices
	const p = vertex(board, a)
	const q = vertex(board, b)

	return {
		x: (p.x + q.x) / 2,
		y: (p.y + q.y) / 2,
		deg: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI,
	}
}

const renderArtwork = <M>(h: Html.H<M>, node: Artwork): View.Content<M> => {
	const attrs = Record.fromEntries(node.attributes)
	const children = Array.map(node.children, child => renderArtwork(h, child))

	return Match.value(node.tag).pipe(
		Match.when("g", () => h.g.attrs(attrs).children(...children)),
		Match.when("path", () => h.path.attrs(attrs).children(...children)),
		Match.when("ellipse", () => h.ellipse.attrs(attrs).children(...children)),
		Match.when("polygon", () => h.polygon.attrs(attrs).children(...children)),
		Match.when("defs", () => h.defs.attrs(attrs).children(...children)),
		Match.when("clipPath", () => h.clipPath.attrs(attrs).children(...children)),
		Match.exhaustive,
	)
}

const boardDefs = <M>(h: Html.H<M>, _key: string) =>
	h.defs.children(
		h.clipPath.id(terrainClipId).children(h.polygon.attr("points", terrainPoints)),
		...Array.map(terrains, terrain =>
			h.g
				.id(`terrain-${terrain}`)
				.children(renderArtwork(h, terrainArtwork({ terrain, clipId: terrainClipId }))),
		),
		...Array.flatMap(seatColorEntries, ([name, color]) =>
			Array.map(pieceKinds, kind =>
				h.g.id(`piece-${name}-${kind}`).children(renderArtwork(h, pieceArtwork({ kind, color }))),
			),
		),
		h.g.id("piece-robber").children(renderArtwork(h, robberArtwork())),
	)

const numberToken = <M>(h: Html.H<M>, number: number) => {
	const ink = number === 6 || number === 8 ? "#ad382b" : "#30342b"
	const pips = 6 - Math.abs(7 - number)

	return h.g.attr("data-slot", "board-number").children(
		h.circle.attrs({ cx: "0", cy: "2", r: "20", fill: "#172d24", "fill-opacity": "0.25" }),
		h.circle.attrs({
			cx: "0",
			cy: "0",
			r: "20",
			fill: "#f3e5bd",
			stroke: "#b39a63",
			"stroke-width": "1.5",
		}),
		h.circle.attrs({
			cx: "0",
			cy: "0",
			r: "17",
			fill: "none",
			stroke: "#d5bd86",
			"stroke-width": "0.7",
		}),
		...Array.makeBy(pips, i =>
			h.circle.attrs({
				cx: String((i - (pips - 1) / 2) * 4.8),
				cy: "12",
				r: "1.5",
				fill: ink,
			}),
		),
		h.svgText
			.attrs({
				x: "0",
				y: "-3",
				fill: ink,
				"font-family": "Georgia, serif",
				"font-size": "25",
				"font-weight": "bold",
				"text-anchor": "middle",
				"dominant-baseline": "central",
			})
			.children(String(number)),
	)
}

const staticBoardLayer = <M>(h: Html.H<M>, board: Board) => {
	const coast = Array.map(board.coast, id => {
		const [a, b] = edge(board, id).vertices
		const p = vertex(board, a)
		const q = vertex(board, b)

		return { x: ((p.x + q.x) / 2) * 1.23, y: ((p.y + q.y) / 2) * 1.23 }
	})

	const seaPoints = Array.join(
		Array.map(coast, p => `${p.x},${p.y}`),
		" ",
	)

	const seaFrame = h.g.attr("data-slot", "board-sea").children(
		h.polygon.attrs({
			points: seaPoints,
			fill: "#113f54",
			stroke: "#0b3043",
			"stroke-width": "20",
			"stroke-linejoin": "round",
		}),
		h.polygon.attrs({
			points: seaPoints,
			fill: "none",
			stroke: "#6995a2",
			"stroke-opacity": "0.4",
			"stroke-width": "1.5",
			"stroke-linejoin": "round",
		}),
		...Array.map(board.frames, frame => {
			const firstCoast = Array.getUnsafe(frame.coast, 0)

			// Generated frames contain coast edges from this board; missing IDs mean corrupt topology.
			const coastIndex = Option.getOrThrow(
				Array.findFirstIndex(board.coast, id => id === firstCoast),
			)

			const p = Array.getUnsafe(coast, coastIndex)

			return h.line.attrs({
				x1: String(p.x * 0.93),
				y1: String(p.y * 0.93),
				x2: String(p.x * 1.025),
				y2: String(p.y * 1.025),
				stroke: "#7ca1ad",
				"stroke-opacity": "0.35",
				"stroke-width": "2",
			})
		}),
	)

	const hexes = h.g.attr("data-slot", "board-hexes").children(
		...Array.map(board.hexes, hex => {
			const pos = hexCenter(hex)

			return h.g
				.key(hex.id)
				.attrs({
					"data-slot": "board-hex",
					"data-hex-id": hex.id,
					transform: `translate(${pos.x} ${pos.y})`,
				})
				.children(
					h.use.attr("href", `#terrain-${hex.face.terrain}`),
					...("number" in hex.face ? [numberToken(h, hex.face.number)] : []),
				)
		}),
	)

	const ports = h.g.attr("data-slot", "board-ports").children(
		...Array.map(board.ports, port => {
			const [a, b] = edge(board, port.edge).vertices
			const p = vertex(board, a)
			const q = vertex(board, b)
			const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
			const length = Math.hypot(mid.x, mid.y)
			const dx = mid.x / length
			const dy = mid.y / length
			const x = mid.x + dx * 44
			const y = mid.y + dy * 44

			return h.g
				.key(port.id)
				.attrs({ "data-slot": "board-port", "data-port-id": port.id })
				.children(
					...Array.map([p, q], point =>
						h.line.attrs({
							x1: String(point.x),
							y1: String(point.y),
							x2: String(point.x + dx * 25),
							y2: String(point.y + dy * 25),
							stroke: "#c5ae7a",
							"stroke-width": "6",
							"stroke-linecap": "round",
						}),
					),
					h.circle.attrs({
						cx: String(x),
						cy: String(y),
						r: "21",
						fill: "#efe0b9",
						stroke: "#b99b5e",
						"stroke-width": "2",
					}),
					h.svgText
						.attrs({
							x: String(x),
							y: String(y - 5),
							fill: "#17313d",
							"font-family": "system-ui",
							"font-size": "13",
							"font-weight": "bold",
							"text-anchor": "middle",
							"dominant-baseline": "central",
						})
						.children(`${port.trade.ratio}:1`),
					h.svgText
						.attrs({
							x: String(x),
							y: String(y + 8),
							fill: "#17313d",
							"font-family": "system-ui",
							"font-size": "8",
							"text-anchor": "middle",
							"dominant-baseline": "central",
						})
						.children(port.trade.kind === "generic" ? "Any" : port.trade.resource),
				)
		}),
	)

	return h.g.attr("data-slot", "board-static").children(seaFrame, hexes, ports)
}

type PositionedY = { readonly y: number }

const buildingByY = Order.mapInput(Order.Number, (item: PositionedY) => item.y)

type SvgBoardInput<M> = {
	readonly board: Board
	readonly pieces: Pieces
	readonly ariaLabel: string
	readonly h: Html.H<M>
}

export const svgBoard = <M>({ board, pieces, ariaLabel, h }: SvgBoardInput<M>) => {
	const colorOf = (seat: Pieces["seats"][number]["id"]) =>
		// Engine projections include every piece owner; absence means a mismatched projection.
		Option.getOrThrow(Array.findFirst(pieces.seats, item => item.id === seat)).color

	const roads = h.g.attr("data-slot", "board-roads").children(
		...Array.map(pieces.roads, piece => {
			const { x, y, deg } = edgePoints(board, piece.edge)
			const color = colorOf(piece.seat)

			return h.use.key(piece.edge).attrs({
				href: `#piece-${color}-road`,
				transform: `translate(${x} ${y}) rotate(${deg}) scale(0.72) translate(-1 -2)`,
				"data-slot": "board-road",
				"data-edge-id": piece.edge,
			})
		}),
	)

	const sortedBuildings = Array.sort(
		Array.map(pieces.buildings, piece => ({ piece, ...vertex(board, piece.vertex) })),
		buildingByY,
	)

	const buildings = h.g.attr("data-slot", "board-buildings").children(
		...Array.map(sortedBuildings, ({ piece, x, y }) => {
			const scale = piece.kind === "city" ? 0.6 : 0.66
			const color = colorOf(piece.seat)

			return h.use.key(`${piece.vertex}:${piece.kind}`).attrs({
				href: `#piece-${color}-${piece.kind}`,
				transform: `translate(${x} ${y}) scale(${scale})`,
				"data-slot": "board-building",
				"data-vertex-id": piece.vertex,
				"data-kind": piece.kind,
			})
		}),
	)

	const robberHex = Array.findFirst(board.hexes, hex => hex.id === pieces.robber)

	const robber = Option.match(robberHex, {
		onNone: () => [],
		onSome: hex => {
			const pos = hexCenter(hex)

			return [
				h.use.attrs({
					href: "#piece-robber",
					transform: `translate(${pos.x} ${pos.y})`,
					"data-slot": "board-robber",
					"data-hex-id": pieces.robber,
				}),
			]
		},
	})

	return h.svg
		.class(cn("block aspect-board h-auto w-full min-w-0 select-none drop-shadow-board"))
		.attrs({
			viewBox,
			"data-slot": "board",
			role: "img",
			"aria-label": ariaLabel,
		})
		.children(
			h.lazy(boardDefs, "board-defs"),
			h.lazy(staticBoardLayer, board),
			roads,
			buildings,
			...robber,
		)
}
