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

const face = <M>(h: Html.H<M>, points: ReadonlyArray<Point>, fill: string) =>
	h.polygon.attrs({ points: text(points), fill })

type PrismInput = {
	readonly outline: ReadonlyArray<Point>
	readonly from: number
	readonly to: number
	readonly paint: Paint
}

/** An upright block over any convex outline, clockwise on the screen: the sides the eye sees, then the top. */
const prism = <M>(h: Html.H<M>, { outline, from, to, paint }: PrismInput) => [
	...Array.flatMap(outline, (a, index) => {
		const b = Array.getUnsafe(outline, (index + 1) % outline.length)

		// Clockwise, a side faces the eye when it runs right to left.
		return b.x - a.x >= -0.01
			? []
			: [
					face(
						h,
						[project(a, from), project(b, from), project(b, to), project(a, to)],
						b.y < a.y ? paint.sun : paint.shade,
					),
				]
	}),
	face(
		h,
		Array.map(outline, point => project(point, to)),
		paint.top,
	),
]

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

const house = <M>(h: Html.H<M>, { at: { x, y }, size, tall, paint }: HouseInput) => {
	const w = 10.5 * size
	const d = 10 * size
	const eave = tall
	const ridge = eave + 10 * size

	return [
		face(
			h,
			[
				project({ x: x - w, y: y + d }),
				project({ x: x + w, y: y + d }),
				project({ x: x + w, y: y + d }, eave),
				project({ x, y: y + d }, ridge),
				project({ x: x - w, y: y + d }, eave),
			],
			paint.sun,
		),
		face(
			h,
			[
				project({ x: x - w, y: y + d }, eave),
				project({ x, y: y + d }, ridge),
				project({ x, y: y - d }, ridge),
				project({ x: x - w, y: y - d }, eave),
			],
			paint.top,
		),
		face(
			h,
			[
				project({ x: x + w, y: y + d }, eave),
				project({ x, y: y + d }, ridge),
				project({ x, y: y - d }, ridge),
				project({ x: x + w, y: y - d }, eave),
			],
			paint.shade,
		),
	]
}

const shadow = <M>(h: Html.H<M>, { x, y }: Point, rx: number) => {
	const at = project({ x: x + rx * 0.45, y: y + 3 })

	return h.ellipse.attrs({
		cx: show(at.x),
		cy: show(at.y),
		rx: String(rx),
		ry: String(rx * 0.5),
		fill: "#3b1f2b",
		"fill-opacity": "0.22",
	})
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const settlement = <M>(h: Html.H<M>, at: Point, paint: Paint) => [
	shadow(h, at, 16),
	...house(h, { at, size: 1, tall: 9, paint }),
]

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const city = <M>(h: Html.H<M>, at: Point, paint: Paint) => [
	shadow(h, at, 24),
	...house(h, { at: { x: at.x - 6, y: at.y - 1 }, size: 0.92, tall: 19, paint }),
	...house(h, { at: { x: at.x + 9, y: at.y + 4 }, size: 0.92, tall: 8, paint }),
]

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const road = <M>(h: Html.H<M>, [a, b]: readonly [Point, Point], paint: Paint) => {
	const length = Math.hypot(b.x - a.x, b.y - a.y)
	const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
	const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
	const l = length * 0.33
	const w = 5

	const outline = [
		{ x: mid.x - along.x * l + along.y * w, y: mid.y - along.y * l - along.x * w },
		{ x: mid.x + along.x * l + along.y * w, y: mid.y + along.y * l - along.x * w },
		{ x: mid.x + along.x * l - along.y * w, y: mid.y + along.y * l + along.x * w },
		{ x: mid.x - along.x * l - along.y * w, y: mid.y - along.y * l + along.x * w },
	]

	// A road lies along its edge, so its outline is already as the screen shows it.
	const lying = Array.map(outline, ({ x, y }) => ({ x, y: y / depth }))

	return [
		h.polygon.attrs({
			points: text(Array.map(outline, ({ x, y }) => ({ x: x + 3, y: y + 4 }))),
			fill: "#3b1f2b",
			"fill-opacity": "0.25",
		}),
		...prism(h, { outline: lying, from: 0, to: 6, paint }),
	]
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const robber = <M>(h: Html.H<M>, at: Point) => {
	const base = project(at)

	return [
		shadow(h, at, 17),
		h.path.attrs({
			d: `M${base.x - 13} ${base.y} Q${base.x - 13} ${base.y + 8} ${base.x} ${base.y + 8} T${base.x + 13} ${base.y} Q${base.x + 5} ${base.y - 10} ${base.x + 5} ${base.y - 26} L${base.x - 5} ${base.y - 26} Q${base.x - 5} ${base.y - 10} ${base.x - 13} ${base.y}Z`,
			fill: "#5b3f4e",
			stroke: "#fff8e6",
			"stroke-width": "4",
			"stroke-linejoin": "round",
			"paint-order": "stroke",
		}),
		h.path.attrs({
			d: `M${base.x} ${base.y + 8} Q${base.x + 13} ${base.y + 8} ${base.x + 13} ${base.y} Q${base.x + 5} ${base.y - 10} ${base.x + 5} ${base.y - 26} L${base.x + 1} ${base.y - 26}Z`,
			fill: "#2c1b24",
		}),
		h.circle.attrs({
			cx: String(base.x),
			cy: String(base.y - 33),
			r: "9.5",
			fill: "#5b3f4e",
			stroke: "#fff8e6",
			"stroke-width": "4",
			"stroke-linejoin": "round",
			"paint-order": "stroke",
		}),
		h.circle.attrs({
			cx: String(base.x - 3),
			cy: String(base.y - 36),
			r: "3",
			fill: "#94798a",
		}),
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
export const pieceArt = <M>(h: Html.H<M>, kind: PieceKind, color: SeatColor) =>
	h.svg
		.attrs({ viewBox: "-30 -40 62 56", "aria-hidden": "true" })
		.children(
			...(kind === "road"
				? road(h, lyingRoad, seatPaint[color])
				: (kind === "city" ? city : settlement)(h, { x: 0, y: 0 }, seatPaint[color])),
		)
