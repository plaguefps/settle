import type { Board } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { Array, Option, Order } from "effect"
import { resourcePictures } from "../art/resources"
import { cn } from "../lib/cn"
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
import { buildingKey, type Pieces } from "./board-renderer"
import { dock } from "./dock"
import { dust } from "./dust"
import { city, road, robber, seatPaint, settlement } from "./solids"
import { terrainArt } from "./terrain"
import { hexPath, scenery } from "./tiles"

type Hex = Board["hexes"][number]

type Port = Board["ports"][number]

const clipId = "board-hex-clip"

const glowIds = { rim: "board-glow-rim", band: "board-glow-band" } as const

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

/** A port's token: its resource's card colours, or paper for one that takes anything. */
const signs = {
	lumber: { fill: "fill-lumber", ink: "fill-lumber-on" },
	wool: { fill: "fill-wool", ink: "fill-wool-on" },
	grain: { fill: "fill-grain", ink: "fill-grain-on" },
	brick: { fill: "fill-brick", ink: "fill-brick-on" },
	ore: { fill: "fill-ore", ink: "fill-ore-on" },
	generic: { fill: "fill-paper", ink: "fill-ink" },
} as const

const signRadius = 22

/** How far down the sand and the water's shade show under the island. */
const sandDepth = 7

/** What a port takes, over its ratio: the resource's picture, or a question mark for anything. */
const portGoods = <M>(h: Html.H<M>, { trade }: Port) =>
	trade.kind === "resource"
		? h.image.attrs({
				href: resourcePictures[trade.resource],
				x: "-14",
				y: "-21.5",
				width: "28",
				height: "28",
			})
		: h.svgText
				.class(cn(signs.generic.ink))
				.attrs({ y: "2", "font-size": "22", "font-weight": "800", "text-anchor": "middle" })
				.children("?")

const portMark = <M>(h: Html.H<M>, board: Board, port: Port) => {
	const ends = edgeEnds(board, port.edge)
	const mid = middle(ends)
	const [a, b] = ends
	const length = Math.hypot(b.x - a.x, b.y - a.y)
	// Square to its own side of the tile, so both docks are as long; of the two ways, the one out to sea.
	const square = { x: (b.y - a.y) / length, y: (a.x - b.x) / length }
	const seaward = Math.sign(square.x * mid.x + square.y * mid.y)
	const out = { x: square.x * seaward, y: square.y * seaward }
	// The sand's thickness shows below the island, so a port there stands that much farther out.
	const reach = 42 + Math.max(0, out.y) * sandDepth
	const sign = { x: mid.x + out.x * reach, y: mid.y + out.y * reach }
	const { fill, ink } = signs[port.trade.kind === "resource" ? port.trade.resource : "generic"]

	return h.g
		.key(port.id)
		.attrs({ "data-slot": "board-port", "data-port-id": port.id })
		.children(
			...Array.map(ends, end =>
				dock(h, {
					// In from the corner, so the sand covers all of its shore end.
					from: {
						x: end.x + (mid.x - end.x) * 0.22 + out.x * 3,
						y: end.y + (mid.y - end.y) * 0.22 + out.y * 3,
					},
					to: { x: end.x + (sign.x - end.x) * 0.7, y: end.y + (sign.y - end.y) * 0.7 },
				}),
			),
			h.g.attr("transform", translate(sign)).children(
				h.circle.attrs({ cy: "3.5", r: String(signRadius), fill: "#1f6fa5" }),
				h.circle.class(cn(fill)).attrs({ r: String(signRadius) }),
				h.circle.attrs({
					r: String(signRadius - 1),
					fill: "none",
					stroke: "#ffffff",
					"stroke-opacity": "0.6",
					"stroke-width": "2",
				}),
				portGoods(h, port),
				h.svgText
					.class(cn(ink))
					.attrs({ y: "15", "font-size": "13", "font-weight": "800", "text-anchor": "middle" })
					.children(`${port.trade.ratio}:1`),
			),
		)
}

/** One card of sand under every tile, so the seams are where roads go. */
const sand = <M>(h: Html.H<M>, board: Board) => {
	const coast = coastOf(board)
	const card = { "stroke-width": "13", "stroke-linejoin": "round" } as const

	return h.g.children(
		h.polygon.attrs({
			...card,
			points: outlineOf(coast, sandDepth),
			fill: "#3a93c4",
			stroke: "#3a93c4",
		}),
		h.polygon.attrs({ ...card, points: outlineOf(coast, 4), fill: "#c9a866", stroke: "#c9a866" }),
		h.polygon.attrs({ ...card, points: outlineOf(coast), fill: "#f7e6ba", stroke: "#f7e6ba" }),
	)
}

const tile = <M>(h: Html.H<M>, hex: Hex) =>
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
				.children(...scenery(h, hex.face.terrain)),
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
				h.circle.attrs({ cx: "1.5", cy: "3", r: "18.6", fill: "#2b1420", "fill-opacity": "0.45" }),
				h.circle.attrs({ r: "18", fill: "#fff8e6" }),
				h.circle.attrs({
					r: "16.4",
					fill: "none",
					stroke: "#c9a866",
					"stroke-opacity": "0.55",
					"stroke-width": "1",
				}),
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
			h.defs.children(
				h.clipPath.id(clipId).children(h.path.attr("d", hexPath)),
				...terrainArt(h),
				...glowArt(h),
			),
			h.g.children(...Array.map(board.ports, port => portMark(h, board, port))),
			sand(h, board),
			...Array.map(board.hexes, hex => tile(h, hex)),
			...Array.flatMap(board.hexes, hex => token(h, hex)),
		)

/** What the glow is made of: light gathered at a tile's rim, and the band that crosses it. */
const glowArt = <M>(h: Html.H<M>) => [
	h.radialGradient
		.id(glowIds.rim)
		.children(
			h.stop.attrs({ offset: "0.5", "stop-color": "#ffe58a", "stop-opacity": "0" }),
			h.stop.attrs({ offset: "1", "stop-color": "#ffe58a", "stop-opacity": "0.42" }),
		),
	h.linearGradient
		.id(glowIds.band)
		.children(
			h.stop.attrs({ offset: "0", "stop-color": "#ffffff", "stop-opacity": "0" }),
			h.stop.attrs({ offset: "0.5", "stop-color": "#ffffff", "stop-opacity": "0.8" }),
			h.stop.attrs({ offset: "1", "stop-color": "#ffffff", "stop-opacity": "0" }),
		),
]

/** A wide golden halo that spills onto the sand, and a fine hot line inside it. */
const glowStrokes = [
	{ look: cn("glow-halo"), stroke: "#ffc21a", width: "20" },
	{ look: cn("glow-line"), stroke: "#fffbe6", width: "4.5" },
] as const

/**
 * The light on a tile whose number was rolled. Every numbered tile keeps one, out until its roll, so
 * the light fades both in and out. Its middle is clear, so the number and the ground stay readable.
 */
const glow = <M>(h: Html.H<M>, hex: Hex, lit: boolean) =>
	h.g
		.key(`glow-${hex.id}`)
		.class(cn("tile-glow"))
		.attrs({
			"data-slot": "board-glow",
			"data-lit": String(lit),
			transform: `${translate(hexCenter(hex))} scale(.93)`,
		})
		.children(
			...Array.map(glowStrokes, ({ look, stroke, width }) =>
				h.path.class(look).attrs({
					d: hexPath,
					fill: "none",
					stroke,
					"stroke-width": width,
					"stroke-linejoin": "round",
				}),
			),
			h.path.attrs({ d: hexPath, fill: `url(#${glowIds.rim})` }),
			h.g.attr("clip-path", `url(#${clipId})`).children(
				h.rect.class(cn("tile-shimmer")).attrs({
					x: "-24",
					y: "-70",
					width: "48",
					height: "140",
					fill: `url(#${glowIds.band})`,
				}),
			),
		)

/** How far below a tile's centre the robber's feet are, so that it stands on the number it blocks. */
const robberFoot = 19

const robbedShade = <M>(h: Html.H<M>) =>
	h.path.attrs({ d: hexPath, transform: "scale(.93)", fill: "#2c1b24", "fill-opacity": "0.42" })

/** A tile as the robber would leave it. The consumer sizes it to `side` board units. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const robberPreview = <M>(h: Html.H<M>, side: number) =>
	h.svg
		.class(cn("size-full overflow-visible"))
		.attrs({ viewBox: `${-side / 2} ${-side / 2} ${side} ${side}`, "aria-hidden": "true" })
		.children(robbedShade(h), ...robber(h, { x: 0, y: robberFoot }))

type Standing = { readonly y: number }

/** What stands nearer the player is drawn over what stands behind it. */
const byDepth = Order.mapInput(Order.Number, ({ y }: Standing) => y)

type SvgBoardInput<M> = {
	readonly board: Board
	readonly pieces: Pieces
	/** The keys of the pieces put down while this board was on the screen: these drop onto it. */
	readonly placed: ReadonlyArray<string>
	/** The number just rolled, whose tiles glow. */
	readonly rolled: Option.Option<number>
	readonly ariaLabel: string
	readonly h: Html.H<M>
}

/** The board laid flat on the table, with wooden pieces standing on it. */
export const svgBoard = <M>({ board, pieces, placed, rolled, ariaLabel, h }: SvgBoardInput<M>) => {
	const paintOf = (seat: Pieces["seats"][number]["id"]) =>
		// Engine projections include every piece owner; absence means a mismatched projection.
		seatPaint[Option.getOrThrow(Array.findFirst(pieces.seats, item => item.id === seat)).color]

	const robbed = Array.filter(board.hexes, hex => hex.id === pieces.robber)

	const glows = Array.flatMap(board.hexes, hex =>
		"number" in hex.face
			? [glow(h, hex, Option.contains(rolled, hex.face.number) && hex.id !== pieces.robber)]
			: [],
	)

	const standing = Array.sort(
		[
			...Array.map(pieces.buildings, piece => {
				const at = vertexPoint(board, piece.vertex)
				const key = buildingKey(piece)
				const isCity = piece.kind === "city"
				const paint = paintOf(piece.seat)
				const origin = { x: 0, y: 0 }
				const { shadow, body } = (isCity ? city : settlement)(h, origin, paint)
				const lands = placed.includes(key)

				return {
					y: at.y,
					node: h.g
						.key(key)
						.attrs({
							"data-slot": "board-building",
							"data-vertex-id": piece.vertex,
							"data-kind": piece.kind,
							transform: translate(at),
						})
						.children(
							// The settlement a city replaces stands until the city comes down on it.
							...(lands && isCity
								? [
										h.g
											.class(cn("on-ground animate-crushed opacity-0"))
											.children(...settlement(h, origin, paint).body),
									]
								: []),
							h.g.class(cn(lands && "on-middle animate-loom")).children(...shadow),
							h.g.class(cn(lands && "on-ground animate-drop")).children(...body),
							...(lands
								? [
										dust(h, {
											at: { x: 0, y: 9 },
											reach: { x: isCity ? 21 : 14, y: 0 },
											bothSides: false,
										}),
									]
								: []),
						),
				}
			}),
			...Array.map(robbed, hex => {
				const { x, y } = hexCenter(hex)

				return {
					y: y + robberFoot,
					node: h.g
						.key("robber")
						.class(cn("transition-transform duration-500 ease-in-out"))
						.attrs({ "data-slot": "board-robber", "data-hex-id": hex.id })
						.style({ transform: `translate(${show(x)}px, ${show(y + robberFoot)}px)` })
						.children(...robber(h, { x: 0, y: 0 })),
				}
			}),
		],
		byDepth,
	)

	// A layer of its own, or WebKit paints the whole board again when anything near it changes.
	return h.svg
		.class(cn("block size-full overflow-visible select-none will-change-transform"))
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
				h.g
					.key("robbed")
					.attr("transform", translate(hexCenter(hex)))
					.children(robbedShade(h)),
			),
			...glows,
			h.g.attr("data-slot", "board-roads").children(
				...Array.map(pieces.roads, piece => {
					const ends = edgeEnds(board, piece.edge)
					const [a, b] = ends
					const { shadow, body } = road(h, ends, paintOf(piece.seat))
					const lands = placed.includes(piece.edge)

					return h.g
						.key(piece.edge)
						.attrs({ "data-slot": "board-road", "data-edge-id": piece.edge })
						.children(
							h.g.class(cn(lands && "on-middle animate-loom")).children(...shadow),
							...(lands
								? [
										dust(h, {
											at: middle(ends),
											reach: { x: (b.x - a.x) * 0.33, y: (b.y - a.y) * 0.33 },
											bothSides: true,
										}),
									]
								: []),
							h.g.class(cn(lands && "on-middle animate-drop-flat")).children(...body),
						)
				}),
			),
			h.g.attr("data-slot", "board-buildings").children(...Array.map(standing, ({ node }) => node)),
		)
}
