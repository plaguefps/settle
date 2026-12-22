import type { Pieces } from "./board-renderer"
import type { Board } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { Array, Option, Order } from "effect"
import { cn } from "../cn"
import {
	boardView,
	coastOf,
	edgeEnds,
	hexCenter,
	middle,
	type Point,
	show,
	vertexPoint,
} from "./board-geometry"
import { city, road, robber, seatPaint, settlement } from "./solids"
import { ground, hexPath, symbols } from "./tiles"

type Hex = Board["hexes"][number]

type Port = Board["ports"][number]

const clipId = "board-hex-clip"

const outlineOf = (points: ReadonlyArray<Point>, down = 0) =>
	Array.join(
		Array.map(points, ({ x, y }) => `${show(x)},${show(y + down)}`),
		" ",
	)

const hexagon = (radius: number) =>
	Array.makeBy(6, index => ({
		x: radius * Math.cos((index * Math.PI) / 3),
		y: radius * Math.sin((index * Math.PI) / 3),
	}))

const translate = ({ x, y }: Point) => `translate(${show(x)} ${show(y)})`

/** The frame of sea the island is laid in. */
const sea = <M>(h: Html.H<M>, _key: string) =>
	h.g.attr("data-slot", "board-sea").children(
		h.polygon.attrs({
			points: outlineOf(hexagon(336), 26),
			transform: "translate(18 0)",
			fill: "#7a4a10",
			"fill-opacity": "0.2",
		}),
		h.polygon.attrs({ points: outlineOf(hexagon(338), 14), fill: "#1f6fa5" }),
		h.polygon.attrs({ points: outlineOf(hexagon(338)), fill: "#2f8fcb" }),
		h.polygon.attrs({ points: outlineOf(hexagon(327)), fill: "#58b7ea" }),
		h.polygon.attrs({ points: outlineOf(hexagon(300)), fill: "#7cccf2" }),
	)

/** A port's sign: its resource's colour, or paper for one that takes anything. */
const signs = {
	lumber: { fill: "#3f8a4d", ink: "#fff" },
	wool: { fill: "#8bbf47", ink: "#3b1f2b" },
	grain: { fill: "#eab92c", ink: "#3b1f2b" },
	brick: { fill: "#d67544", ink: "#fff" },
	ore: { fill: "#8f99b0", ink: "#fff" },
	generic: { fill: "#fff8e6", ink: "#3b1f2b" },
} as const

const portMark = <M>(h: Html.H<M>, board: Board, port: Port) => {
	const ends = edgeEnds(board, port.edge)
	const mid = middle(ends)
	const length = Math.hypot(mid.x, mid.y)
	const out = { x: mid.x / length, y: mid.y / length }
	const sign = { x: mid.x + out.x * 34, y: mid.y + out.y * 34 }
	const { fill, ink } = signs[port.trade.kind === "resource" ? port.trade.resource : "generic"]

	return h.g
		.key(port.id)
		.attrs({ "data-slot": "board-port", "data-port-id": port.id })
		.children(
			...Array.map(ends, end =>
				h.line.attrs({
					x1: show(end.x + out.x * 5),
					y1: show(end.y + out.y * 5),
					x2: show(end.x + (sign.x - end.x) * 0.6 + out.x * 4),
					y2: show(end.y + (sign.y - end.y) * 0.6 + out.y * 4),
					stroke: "#b9743c",
					"stroke-width": "6.5",
					"stroke-linecap": "round",
				}),
			),
			h.circle.attrs({ cx: show(sign.x), cy: show(sign.y + 4), r: "17", fill: "#1f6fa5" }),
			h.circle.attrs({ cx: show(sign.x), cy: show(sign.y), r: "17", fill }),
			h.svgText
				.attrs({
					x: show(sign.x),
					y: show(sign.y + 5),
					fill: ink,
					"font-size": "14.5",
					"font-weight": "800",
					"text-anchor": "middle",
				})
				.children(`${port.trade.ratio}:1`),
		)
}

/** One card of sand under every tile, so the seams are where roads go. */
const sand = <M>(h: Html.H<M>, board: Board) => {
	const coast = coastOf(board)
	const card = { "stroke-width": "13", "stroke-linejoin": "round" } as const

	return h.g.children(
		h.polygon.attrs({ ...card, points: outlineOf(coast, 7), fill: "#3a93c4", stroke: "#3a93c4" }),
		h.polygon.attrs({ ...card, points: outlineOf(coast, 4), fill: "#c9a866", stroke: "#c9a866" }),
		h.polygon.attrs({ ...card, points: outlineOf(coast), fill: "#f7e6ba", stroke: "#f7e6ba" }),
	)
}

const tile = <M>(h: Html.H<M>, hex: Hex, index: number) =>
	h.g
		.key(hex.id)
		.attrs({
			"data-slot": "board-hex",
			"data-hex-id": hex.id,
			transform: translate(hexCenter(hex)),
		})
		.children(
			h.g
				.attrs({ transform: "scale(.93)", "clip-path": `url(#${clipId})` })
				.children(
					h.path.attrs({ d: hexPath, fill: ground[hex.face.terrain] }),
					...symbols(h, hex.face.terrain, index * 17),
				),
		)

/** How many of the 36 rolls give this number. */
const oddsOf = (number: number) => 6 - Math.abs(7 - number)

const token = <M>(h: Html.H<M>, hex: Hex) => {
	const { face } = hex

	if (!("number" in face)) return []
	const pips = oddsOf(face.number)
	const ink = pips === 5 ? "#d0291f" : "#3b1f2b"

	return [
		h.g
			.key(`number-${hex.id}`)
			.attrs({ "data-slot": "board-number", transform: translate(hexCenter(hex)) })
			.children(
				h.circle.attrs({ cy: "3", r: "18", fill: "#3b1f2b", "fill-opacity": "0.3" }),
				h.circle.attrs({ r: "18", fill: "#fff8e6" }),
				h.svgText
					.attrs({
						y: "4.5",
						fill: ink,
						"font-size": "20",
						"font-weight": "800",
						"text-anchor": "middle",
					})
					.children(String(face.number)),
				...Array.makeBy(pips, index =>
					h.circle.attrs({
						cx: show((index - (pips - 1) / 2) * 4.2),
						cy: "10",
						r: "1.4",
						fill: ink,
					}),
				),
			),
	]
}

/** Everything that never changes in a game, so the renderer skips it between moves. */
const land = <M>(h: Html.H<M>, board: Board) =>
	h.g
		.attr("data-slot", "board-static")
		.children(
			h.defs.children(h.clipPath.id(clipId).children(h.path.attr("d", hexPath))),
			h.g.children(...Array.map(board.ports, port => portMark(h, board, port))),
			sand(h, board),
			...Array.map(board.hexes, (hex, index) => tile(h, hex, index)),
			...Array.flatMap(board.hexes, hex => token(h, hex)),
		)

/** The tiles that just paid, ringed in white over ink so the ring reads on every ground. */
const paidRing = <M>(h: Html.H<M>, hex: Hex) =>
	h.g
		.key(`paid-${hex.id}`)
		.attrs({ "data-slot": "board-paid", transform: translate(hexCenter(hex)) })
		.children(
			...Array.map(
				[
					{ stroke: "#3b1f2b", width: "13" },
					{ stroke: "#ffffff", width: "7" },
				],
				({ stroke, width }) =>
					h.path.class(cn("animate-paid")).attrs({
						d: hexPath,
						fill: "none",
						stroke,
						"stroke-width": width,
						"stroke-linejoin": "round",
					}),
			),
		)

type Standing = { readonly y: number }

/** What stands nearer the player is drawn over what stands behind it. */
const byDepth = Order.mapInput(Order.Number, ({ y }: Standing) => y)

type SvgBoardInput<M> = {
	readonly board: Board
	readonly pieces: Pieces
	/** The number just rolled, whose tiles are ringed. */
	readonly rolled: Option.Option<number>
	readonly ariaLabel: string
	readonly h: Html.H<M>
}

/** The board laid flat on the table, with wooden pieces standing on it. */
export const svgBoard = <M>({ board, pieces, rolled, ariaLabel, h }: SvgBoardInput<M>) => {
	const paintOf = (seat: Pieces["seats"][number]["id"]) =>
		// Engine projections include every piece owner; absence means a mismatched projection.
		seatPaint[Option.getOrThrow(Array.findFirst(pieces.seats, item => item.id === seat)).color]

	const robbed = Array.filter(board.hexes, hex => hex.id === pieces.robber)

	const paid = Array.filter(
		board.hexes,
		({ id, face }) =>
			"number" in face && Option.contains(rolled, face.number) && id !== pieces.robber,
	)

	const standing = Array.sort(
		[
			...Array.map(pieces.buildings, piece => {
				const at = vertexPoint(board, piece.vertex)

				return {
					y: at.y,
					node: h.g
						.key(`${piece.vertex}:${piece.kind}`)
						.attrs({
							"data-slot": "board-building",
							"data-vertex-id": piece.vertex,
							"data-kind": piece.kind,
							transform: translate(at),
						})
						.children(
							h.g
								.class(cn("animate-set"))
								.children(
									...(piece.kind === "city" ? city : settlement)(
										h,
										{ x: 0, y: 0 },
										paintOf(piece.seat),
									),
								),
						),
				}
			}),
			...Array.map(robbed, hex => {
				const { x, y } = hexCenter(hex)

				return {
					y: y + 24,
					node: h.g
						.key("robber")
						.class(cn("transition-transform duration-500 ease-in-out"))
						.attrs({ "data-slot": "board-robber", "data-hex-id": hex.id })
						// Beside the number, so the tile it blocks can still be read.
						.style({ transform: `translate(${show(x + 29)}px, ${show(y + 13)}px)` })
						.children(...robber(h, { x: 0, y: 0 })),
				}
			}),
		],
		byDepth,
	)

	return h.svg
		.class(cn("block size-full overflow-visible select-none"))
		.attrs({
			viewBox: `${boardView.x} ${boardView.y} ${boardView.width} ${boardView.height}`,
			"data-slot": "board",
			role: "img",
			"aria-label": ariaLabel,
		})
		.children(
			h.lazy(sea, "sea"),
			h.lazy(land, board),
			...Array.map(robbed, hex =>
				h.path.key("robbed").attrs({
					d: hexPath,
					transform: `${translate(hexCenter(hex))} scale(.93)`,
					fill: "#2c1b24",
					"fill-opacity": "0.42",
				}),
			),
			...Array.map(paid, hex => paidRing(h, hex)),
			h.g.attr("data-slot", "board-roads").children(
				...Array.map(pieces.roads, piece =>
					h.g
						.key(piece.edge)
						.class(cn("animate-set"))
						.attrs({ "data-slot": "board-road", "data-edge-id": piece.edge })
						.children(...road(h, edgeEnds(board, piece.edge), paintOf(piece.seat))),
				),
			),
			h.g.attr("data-slot", "board-buildings").children(...Array.map(standing, ({ node }) => node)),
		)
}
