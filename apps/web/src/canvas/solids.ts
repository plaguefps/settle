import type { PublicSeat } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { type Point, show } from "./board-geometry"

export type SeatColor = PublicSeat["color"]

/** How much a piece's own depth is squashed. The board lies flat; only what stands on it has sides. */
const depth = 0.72

/** A point of a piece at a height above the board, on the screen. */
const project = ({ x, y }: Point, z = 0) => ({ x, y: y * depth - z })

const text = (points: ReadonlyArray<Point>) =>
	Array.join(
		Array.map(points, ({ x, y }) => `${show(x)},${show(y)}`),
		" ",
	)

/** One material: its face to the sky, to the sun on the left, and in shade. */
export type Paint = { readonly top: string; readonly sun: string; readonly shade: string }

/** One flat side of a piece. */
type Face = { readonly points: ReadonlyArray<Point>; readonly fill: string }

const polygon = <M>(h: Html.H<M>, { points, fill }: Face) =>
	h.polygon.attrs({ points: text(points), fill })

/** The ink round every piece, so that its colour reads on any tile. */
const ink = "#2b1420"

/** A piece's sides, over an outline of them all. */
const solid = <M>(h: Html.H<M>, faces: ReadonlyArray<Face>) => [
	h.path.attrs({
		d: Array.join(
			Array.map(faces, ({ points }) => `M${text(points)}Z`),
			"",
		),
		fill: ink,
		stroke: ink,
		"stroke-width": "2.6",
		"stroke-linejoin": "round",
	}),
	...Array.map(faces, side => polygon(h, side)),
]

type GlazeInput = {
	readonly points: ReadonlyArray<Point>
	/** Light or shade laid over the paint, so one drawing serves every colour. */
	readonly tone: "light" | "dark"
	readonly opacity: number
}

const tones = { light: "#ffffff", dark: ink } as const

const glaze = <M>(h: Html.H<M>, { points, tone, opacity }: GlazeInput) =>
	h.polygon.attrs({ points: text(points), fill: tones[tone], "fill-opacity": String(opacity) })

type StrokeInput = GlazeInput & { readonly width: number }

/** A line of light or shade, such as a seam or a lit edge. */
const stroke = <M>(h: Html.H<M>, { points, tone, opacity, width }: StrokeInput) =>
	h.polyline.attrs({
		points: text(points),
		fill: "none",
		stroke: tones[tone],
		"stroke-opacity": String(opacity),
		"stroke-width": String(width),
		"stroke-linecap": "round",
		"stroke-linejoin": "round",
	})

type PrismInput = {
	readonly outline: ReadonlyArray<Point>
	readonly from: number
	readonly to: number
	readonly paint: Paint
}

/** An upright block over any convex outline, clockwise on the screen: the sides the eye sees, then the top. */
const prism = ({ outline, from, to, paint }: PrismInput): ReadonlyArray<Face> => [
	...Array.flatMap(outline, (a, index) => {
		const b = Array.getUnsafe(outline, (index + 1) % outline.length)

		// Clockwise, a side faces the eye when it runs right to left.
		return b.x - a.x >= -0.01
			? []
			: [
					{
						points: [project(a, from), project(b, from), project(b, to), project(a, to)],
						fill: b.y < a.y ? paint.sun : paint.shade,
					},
				]
	}),
	{ points: Array.map(outline, point => project(point, to)), fill: paint.top },
]

type BlockInput = {
	readonly at: Point
	/** Half its width, and half its depth. */
	readonly half: Point
	readonly from: number
	readonly to: number
	readonly paint: Paint
}

/** A block that stands square to the eye, so only its front and its top show. */
const block = ({ at: { x, y }, half, from, to, paint }: BlockInput) =>
	prism({
		outline: [
			{ x: x - half.x, y: y - half.y },
			{ x: x + half.x, y: y - half.y },
			{ x: x + half.x, y: y + half.y },
			{ x: x - half.x, y: y + half.y },
		],
		from,
		to,
		// A front faces the eye, between the sun and the shade.
		paint: { ...paint, shade: paint.sun },
	})

/** Undyed stone, for footings and chimneys. */
const stone: Paint = { top: "#d9d0c4", sun: "#a89d92", shade: "#7f756d" }

/** A lamp behind a window. */
const lamp = "#ffe08a"

type OpeningInput = {
	/** The middle of its sill, on the screen. */
	readonly at: Point
	readonly width: number
	readonly height: number
	readonly fill: string
}

/** A door or a window under a round arch, in a pale frame. */
const opening = <M>(h: Html.H<M>, { at: { x, y }, width, height, fill }: OpeningInput) => {
	const r = width / 2

	return h.path.attrs({
		d: `M${show(x - r)} ${show(y)}V${show(y - height + r)}A${show(r)} ${show(r)} 0 0 1 ${show(x + r)} ${show(y - height + r)}V${show(y)}Z`,
		fill,
		stroke: ink,
		"stroke-width": "1",
		"stroke-linejoin": "round",
	})
}

/** The three faces of each seat's painted wood. */
export const seatPaint = {
	red: { top: "#ee5a49", sun: "#d43f33", shade: "#a42a26" },
	blue: { top: "#4d8df0", sun: "#2f6cd6", shade: "#1f4ca3" },
	orange: { top: "#ff9d3c", sun: "#ee7f16", shade: "#bb5d08" },
	white: { top: "#ffffff", sun: "#e6e1ee", shade: "#b9b1c8" },
} as const satisfies Record<SeatColor, Paint>

type HouseInput = {
	readonly at: Point
	readonly size: number
	readonly tall: number
	readonly paint: Paint
}

const between = (a: Point, b: Point, part: number): Point => ({
	x: a.x + (b.x - a.x) * part,
	y: a.y + (b.y - a.y) * part,
})

type SlopeInput = {
	readonly eaves: readonly [Point, Point]
	readonly ridge: readonly [Point, Point]
	readonly lit: boolean
}

/** Rows of tiles on one side of a roof, each row's joints between those of the next. */
const tiles = <M>(h: Html.H<M>, { eaves, ridge, lit }: SlopeInput) => {
	const rows = 4

	const at = (row: number, along: number) =>
		between(between(eaves[0], eaves[1], along), between(ridge[0], ridge[1], along), row / rows)

	return Array.flatMap(Array.range(0, rows - 1), row => [
		...(row === 0
			? []
			: [
					stroke(h, {
						points: [at(row, 0), at(row, 1)],
						tone: "dark",
						opacity: lit ? 0.38 : 0.46,
						width: 0.9,
					}),
				]),
		...Array.map(row % 2 === 0 ? [0.25, 0.5, 0.75] : [0.12, 0.38, 0.62, 0.88], along =>
			stroke(h, {
				points: [at(row, along), at(row + 1, along)],
				tone: "dark",
				opacity: 0.16,
				width: 0.6,
			}),
		),
	])
}

/** A gabled house: a stone footing, a tiled roof over its walls, a door and a lit window. */
const house = <M>(h: Html.H<M>, { at, size, tall, paint }: HouseInput) => {
	const { x, y } = at
	const w = 9.6 * size
	const d = 9 * size
	const rise = 10.5 * size
	const ridge = tall + rise
	// The roof hangs over the walls on every side.
	const over = 2.2 * size
	const low = tall - (over * rise) / w
	const front = y + d + 1.6
	const back = y - d
	const thick = 2.3 * size
	const wall = y + d

	const left = [
		project({ x: x - w - over, y: front }, low),
		project({ x: x - w - over, y: back }, low),
	] as const

	const right = [
		project({ x: x + w + over, y: front }, low),
		project({ x: x + w + over, y: back }, low),
	] as const

	const top = [project({ x, y: front }, ridge), project({ x, y: back }, ridge)] as const
	const down = ({ x, y }: Point) => ({ x, y: y + thick })

	return [
		...solid(h, [
			{
				points: [
					project({ x: x - w, y: wall }),
					project({ x: x + w, y: wall }),
					project({ x: x + w, y: wall }, tall),
					project({ x, y: wall }, ridge),
					project({ x: x - w, y: wall }, tall),
				],
				fill: paint.sun,
			},
			{ points: [left[0], top[0], top[1], left[1]], fill: paint.top },
			{ points: [right[0], top[0], top[1], right[1]], fill: paint.shade },
			{ points: [left[0], top[0], down(top[0]), down(left[0])], fill: paint.top },
			{ points: [right[0], top[0], down(top[0]), down(right[0])], fill: paint.sun },
		]),
		// The wall is darker under the roof, and away from the sun.
		glaze(h, {
			points: [
				project({ x: x - w, y: wall }, tall + 0.4),
				project({ x, y: wall }, ridge),
				project({ x: x + w, y: wall }, tall + 0.4),
				project({ x: x + w, y: wall }, tall - 3.4),
				project({ x, y: wall }, ridge - 5.2),
				project({ x: x - w, y: wall }, tall - 3.4),
			],
			tone: "dark",
			opacity: 0.3,
		}),
		glaze(h, {
			points: [
				project({ x: x + w * 0.45, y: wall }),
				project({ x: x + w, y: wall }),
				project({ x: x + w, y: wall }, tall),
				project({ x: x + w * 0.45, y: wall }, tall + rise * 0.55),
			],
			tone: "dark",
			opacity: 0.13,
		}),
		polygon(h, {
			points: [
				project({ x: x - w, y: wall }),
				project({ x: x + w, y: wall }),
				project({ x: x + w, y: wall }, 2.2),
				project({ x: x - w, y: wall }, 2.2),
			],
			fill: stone.sun,
		}),
		...tiles(h, { eaves: left, ridge: top, lit: true }),
		...tiles(h, { eaves: right, ridge: top, lit: false }),
		// The roof's front edge, one board to each side.
		polygon(h, { points: [left[0], top[0], down(top[0]), down(left[0])], fill: paint.top }),
		glaze(h, {
			points: [left[0], top[0], down(top[0]), down(left[0])],
			tone: "light",
			opacity: 0.45,
		}),
		polygon(h, { points: [right[0], top[0], down(top[0]), down(right[0])], fill: paint.sun }),
		glaze(h, {
			points: [right[0], top[0], down(top[0]), down(right[0])],
			tone: "light",
			opacity: 0.16,
		}),
		stroke(h, { points: top, tone: "light", opacity: 0.75, width: 1.5 }),
		stroke(h, { points: left, tone: "light", opacity: 0.4, width: 0.9 }),
		opening(h, {
			at: project({ x, y: wall }),
			width: 5.6 * size,
			height: Math.min(8.6, tall + 1.4) * size,
			fill: "#6b3d22",
		}),
		h.circle.attrs({
			cx: show(x),
			cy: show(project({ x, y: wall }, tall + 3.6 * size).y),
			r: show(1.9 * size),
			fill: lamp,
			stroke: ink,
			"stroke-width": "0.9",
		}),
	]
}

const shadow = <M>(h: Html.H<M>, { x, y }: Point, rx: number) => {
	const at = project({ x: x + rx * 0.5, y: y + 5 })

	return [
		h.ellipse.attrs({
			cx: show(at.x),
			cy: show(at.y),
			rx: String(rx),
			ry: String(rx * 0.5),
			fill: ink,
			"fill-opacity": "0.2",
		}),
		h.ellipse.attrs({
			cx: show(at.x - rx * 0.16),
			cy: show(at.y),
			rx: String(rx * 0.8),
			ry: String(rx * 0.38),
			fill: ink,
			"fill-opacity": "0.26",
		}),
	]
}

/** A chimney on the shaded side of a roof, from the slope it stands on up to its pot. */
const chimney = <M>(h: Html.H<M>, at: Point, [from, to]: readonly [number, number]) => [
	...solid(h, [
		...block({ at, half: { x: 1.9, y: 1.9 }, from, to, paint: stone }),
		...block({ at, half: { x: 2.5, y: 2.5 }, from: to, to: to + 1.8, paint: stone }),
	]),
	glaze(h, {
		points: Array.map(
			[
				{ x: at.x - 1.4, y: at.y - 1.3 },
				{ x: at.x + 1.4, y: at.y - 1.3 },
				{ x: at.x + 1.4, y: at.y + 1.3 },
				{ x: at.x - 1.4, y: at.y + 1.3 },
			],
			point => project(point, to + 1.8),
		),
		tone: "dark",
		opacity: 0.85,
	}),
]

type TowerInput = Omit<HouseInput, "size">

/** A keep: stone courses, lit windows, and a steep roof with a gilded ball on it. */
const tower = <M>(h: Html.H<M>, { at, tall, paint }: TowerInput) => {
	const { x, y } = at
	const w = 7
	const brim = w + 2.2
	const wall = y + w
	const apex = project(at, tall + 18)

	const corner = (dx: number, dy: number) =>
		project({ x: x + dx * brim, y: y + dy * brim }, tall - 1)

	const eave = [corner(-1, 1), corner(1, 1)] as const

	const course = (from: number, to: number, z: number) =>
		stroke(h, {
			points: [project({ x: x + from, y: wall }, z), project({ x: x + to, y: wall }, z)],
			tone: "dark",
			opacity: 0.32,
			width: 0.9,
		})

	return [
		...solid(h, [
			...block({ at, half: { x: w, y: w }, from: 0, to: tall, paint }),
			{ points: [corner(-1, 1), corner(-1, -1), apex], fill: paint.top },
			{ points: [corner(1, 1), corner(1, -1), apex], fill: paint.shade },
			{ points: [...eave, apex], fill: paint.sun },
		]),
		// Under the eaves, and away from the sun.
		glaze(h, {
			points: [
				project({ x: x - w, y: wall }, tall - 2.5),
				project({ x: x + w, y: wall }, tall - 2.5),
				project({ x: x + w, y: wall }, tall - 5.4),
				project({ x: x - w, y: wall }, tall - 5.4),
			],
			tone: "dark",
			opacity: 0.32,
		}),
		glaze(h, {
			points: [
				project({ x: x + w * 0.4, y: wall }),
				project({ x: x + w, y: wall }),
				project({ x: x + w, y: wall }, tall - 3),
				project({ x: x + w * 0.4, y: wall }, tall - 3),
			],
			tone: "dark",
			opacity: 0.16,
		}),
		course(-w + 0.8, -w + 4.2, 11.5),
		course(-w + 0.8, -w + 3.2, 7.5),
		course(-w + 0.8, -w + 4.6, 3.5),
		opening(h, { at: project({ x: x - 0.6, y: wall }, 5.6), width: 3.6, height: 6.4, fill: lamp }),
		glaze(h, {
			points: [between(eave[0], eave[1], 0.5), eave[0], apex],
			tone: "light",
			opacity: 0.2,
		}),
		...Array.map([0.24, 0.48, 0.72], part =>
			stroke(h, {
				points: [between(eave[0], apex, part), between(eave[1], apex, part)],
				tone: "dark",
				opacity: 0.36,
				width: 0.9,
			}),
		),
		stroke(h, { points: [eave[0], apex], tone: "light", opacity: 0.7, width: 1.1 }),
		stroke(h, { points: eave, tone: "light", opacity: 0.55, width: 1.3 }),
		h.circle.attrs({
			cx: show(apex.x),
			cy: show(apex.y),
			r: "1.8",
			fill: "#f0be4d",
			stroke: ink,
			"stroke-width": "0.9",
		}),
	]
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const settlement = <M>(h: Html.H<M>, at: Point, paint: Paint) => ({
	shadow: shadow(h, at, 16),
	/** Its parts, in the order they are drawn. */
	parts: [
		[
			...house(h, { at, size: 1, tall: 8.5, paint }),
			...chimney(h, { x: at.x + 4.8, y: at.y - 3 }, [12.5, 17.5]),
		],
	],
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const city = <M>(h: Html.H<M>, at: Point, paint: Paint) => ({
	shadow: shadow(h, at, 23),
	/** Its parts, in the order they are drawn. */
	parts: [
		tower(h, { at: { x: at.x - 9, y: at.y - 2 }, tall: 19, paint }),
		house(h, { at: { x: at.x + 7.5, y: at.y + 4 }, size: 0.95, tall: 8.5, paint }),
	],
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const road = <M>(h: Html.H<M>, [a, b]: readonly [Point, Point], paint: Paint) => {
	const length = Math.hypot(b.x - a.x, b.y - a.y)
	const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
	const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
	const l = length * 0.33
	const w = 5
	const thick = 5

	/** A place on the road: `u` along it from its middle, and `v` across it. */
	const on = (u: number, v: number) => ({
		x: mid.x + along.x * u + along.y * v,
		y: mid.y + along.y * u - along.x * v,
	})

	const raised = (u: number, v: number) => {
		const { x, y } = on(u, v)

		return { x, y: y - thick }
	}

	const outline = [on(-l, w), on(l, w), on(l, -w), on(-l, -w)]
	// A road lies along its edge, so its outline is already as the screen shows it.
	const lying = Array.map(outline, ({ x, y }) => ({ x, y: y / depth }))
	// Which long side is the upper one depends on which way the edge runs.
	const upper = along.x > 0 ? w : -w
	const planks = 5

	const shadow = [
		h.polygon.attrs({
			points: text(Array.map(outline, ({ x, y }) => ({ x: x + 3.5, y: y + 4 }))),
			fill: ink,
			"fill-opacity": "0.32",
		}),
	]

	const body = [
		...solid(h, prism({ outline: lying, from: 0, to: thick, paint })),
		// Planks laid across, every other one a little paler, and pegged at both ends.
		...Array.flatMap(Array.range(0, planks - 1), index => {
			const from = -l + (index / planks) * l * 2
			const to = from + (l * 2) / planks
			const middle = (from + to) / 2

			return [
				...(index % 2 === 0
					? [
							glaze(h, {
								points: [raised(from, w), raised(to, w), raised(to, -w), raised(from, -w)],
								tone: "light",
								opacity: 0.16,
							}),
						]
					: []),
				...(index === 0
					? []
					: [
							stroke(h, {
								points: [raised(from, w), raised(from, -w)],
								tone: "dark",
								opacity: 0.5,
								width: 0.9,
							}),
						]),
				...Array.map([w - 2, 2 - w], v => {
					const { x, y } = raised(middle, v)

					return h.circle.attrs({
						cx: show(x),
						cy: show(y),
						r: "0.75",
						fill: ink,
						"fill-opacity": "0.5",
					})
				}),
			]
		}),
		stroke(h, {
			points: [raised(-l + 0.6, upper * 0.9), raised(l - 0.6, upper * 0.9)],
			tone: "light",
			opacity: 0.6,
			width: 1.1,
		}),
	]

	/** The part of the board each plank covers, with room for its thickness and its ink. */
	const planksAt = Array.map(Array.range(0, planks - 1), index => {
		const start = index === 0 ? -l - 4 : -l + (index / planks) * l * 2
		const end = index === planks - 1 ? l + 4 : -l + ((index + 1) / planks) * l * 2

		return text([on(start, 16), on(end, 16), on(end, -16), on(start, -16)])
	})

	return { shadow, body, planksAt }
}

/** A hooded thief in a long cloak. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const robber = <M>(h: Html.H<M>, at: Point) => {
	const base = project(at)
	const cloak = "M-14 1Q-14 8 0 8.500 14 8 14 1 10-6 8.500-19L6-26H-6L-8.500-19Q-10-6-14 1Z"

	const hood =
		"M0-46Q-3-43-6.500-39.500-11-34-10-26-6-20.500 0-20.500 6-20.500 10-26 11-34 6.500-39.500 3-43 0-46Z"

	return [
		...shadow(h, at, 17),
		h.g.attrs({ transform: `translate(${show(base.x)} ${show(base.y)})` }).children(
			...Array.map([cloak, hood], d =>
				h.path.attrs({
					d,
					fill: "#fff8e6",
					stroke: "#fff8e6",
					"stroke-width": "4.500",
					"stroke-linejoin": "round",
				}),
			),
			h.path.attrs({ d: cloak, fill: "#4c3644" }),
			// The cloak falls away from the sun, and opens down the front.
			h.path.attrs({
				d: "M2-24Q3-8 6 8.200 14 7 14 1 10-6 8.500-19L6-26Z",
				fill: "#2c1b26",
			}),
			h.path.attrs({ d: "M-1-22Q-3-6-4 8.300L4.500 8.300Q2-6 2-22Z", fill: "#1d1019" }),
			h.path.attrs({
				d: "M-8.500-17Q-9.500-6-12.500 1.500M-5-14Q-5.500-4-8 6",
				fill: "none",
				stroke: "#8a6c7e",
				"stroke-width": "1.300",
				"stroke-linecap": "round",
			}),
			// A belt with a brass buckle.
			h.path.attrs({
				d: "M-9.300-11.500Q0-8.500 9.300-11.500L9.800-8.500Q0-5.500-9.800-8.500Z",
				fill: "#8a4f24",
			}),
			h.rect.attrs({
				x: "-2.200",
				y: "-10.800",
				width: "4.400",
				height: "4.200",
				rx: "0.8",
				fill: "#f0be4d",
			}),
			h.path.attrs({ d: hood, fill: "#5f4555" }),
			h.path.attrs({
				d: "M0-46Q3-43 6.500-39.500 11-34 10-26 6-20.500 0-20.500 5-24 5-31 5-40 0-46Z",
				fill: "#38242f",
			}),
			h.path.attrs({
				d: "M-7.500-37Q-9.500-32-8.700-27",
				fill: "none",
				stroke: "#a98a9c",
				"stroke-width": "1.500",
				"stroke-linecap": "round",
			}),
			h.ellipse.attrs({ cx: "0", cy: "-29.500", rx: "6.400", ry: "6.800", fill: "#150a11" }),
			...Array.map([-2.6, 2.6], x =>
				h.ellipse.attrs({ cx: String(x), cy: "-30", rx: "1.500", ry: "1.900", fill: "#ffd65c" }),
			),
		),
	]
}

/** The pieces a seat builds. */
export type PieceKind = "road" | "settlement" | "city"

const lyingRoad = [
	{ x: -30, y: 12 },
	{ x: 30, y: -16 },
] as const

/** One piece on its own, off the board. The consumer sizes it. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const pieceArt = <M>(h: Html.H<M>, kind: PieceKind, color: SeatColor) => {
	const art = h.svg.attrs({ viewBox: "-31 -42 64 60", "aria-hidden": "true" })

	if (kind === "road") {
		const { shadow, body } = road(h, lyingRoad, seatPaint[color])

		return art.children(...shadow, ...body)
	}

	const { shadow, parts } = (kind === "city" ? city : settlement)(
		h,
		{ x: 0, y: 0 },
		seatPaint[color],
	)

	return art.children(...shadow, ...Array.flatten(parts))
}
