import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { type Point, show } from "./board-geometry"

const ink = "#3a1d10"

const boards = ["#e2a366", "#cf8b4e", "#ecb577", "#d89757"] as const

/** Half a dock's width. */
const half = 5.2

/** How far its deck stands over the water. */
const raised = 3

const outline = (points: ReadonlyArray<Point>) =>
	`M${Array.join(
		Array.map(points, ({ x, y }) => `${show(x)} ${show(y)}`),
		"L",
	)}Z`

/** A post in the water, seen from its top down. */
const post = <M>(h: Html.H<M>, { x, y }: Point) =>
	h.g.attr("transform", `translate(${show(x)} ${show(y)})`).children(
		h.path.attrs({
			d: "M-1.700-3.500V4.500Q0 5.700 1.700 4.500V-3.500Z",
			fill: "#8a5029",
			stroke: ink,
			"stroke-width": "1",
			"stroke-linejoin": "round",
		}),
		h.ellipse.attrs({
			cy: "-3.500",
			rx: "1.900",
			ry: "1.300",
			fill: "#f3c68a",
			stroke: ink,
			"stroke-width": "0.900",
		}),
	)

type Dock = { readonly from: Point; readonly to: Point }

/** A wooden dock from the shore out to a port's token, which lies over its far end. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const dock = <M>(h: Html.H<M>, { from, to }: Dock) => {
	const length = Math.hypot(to.x - from.x, to.y - from.y)
	const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length }

	/** A place `u` along the dock and `v` across it, `down` below its deck. */
	const at = (u: number, v: number, down = 0): Point => ({
		x: from.x + along.x * u - along.y * v,
		y: from.y + along.y * u + along.x * v + down,
	})

	const deck = (down: number) =>
		outline([
			at(0, -half, down),
			at(length, -half, down),
			at(length, half, down),
			at(0, half, down),
		])

	const count = Math.round(length / 4.8)
	const wide = length / count
	// Posts on the far side stand behind the deck, and those on the near side before it.
	const near = along.x < 0 ? -1 : 1
	const moorings = [length * 0.38, length * 0.76] as const

	const posts = (side: number) =>
		Array.map(moorings, u => post(h, at(u, side * (half + 0.6), side === near ? 1 : 0)))

	return h.g.attrs({ "data-slot": "board-dock", "data-length": show(length) }).children(
		h.path.attrs({ d: deck(raised + 3.5), fill: "#1f6fa5", "fill-opacity": "0.5" }),
		...posts(-near),
		// The deck's thickness, then its boards.
		h.path.attrs({
			d: `${deck(raised)}${deck(0)}`,
			fill: "#7c4523",
			stroke: ink,
			"stroke-width": "2",
			"stroke-linejoin": "round",
		}),
		...Array.flatMap(Array.range(0, count - 1), index => {
			const start = index * wide
			const end = start + wide

			return [
				h.path.attrs({
					d: outline([at(start, -half), at(end, -half), at(end, half), at(start, half)]),
					fill: Array.getUnsafe(boards, index % boards.length),
					stroke: "#6b3b1c",
					"stroke-width": "0.800",
				}),
				// Light along each board's edge, its grain, and a nail at both ends.
				h.path.attrs({
					d: `M${show(at(start + 0.9, -half + 0.8).x)} ${show(at(start + 0.9, -half + 0.8).y)}L${show(at(start + 0.9, half - 0.8).x)} ${show(at(start + 0.9, half - 0.8).y)}`,
					stroke: "#ffe0ae",
					"stroke-opacity": "0.75",
					"stroke-width": "0.700",
				}),
				...Array.map([1.4 - half, half - 1.4], v => {
					const { x, y } = at(start + wide * 0.62, v)

					return h.circle.attrs({ cx: show(x), cy: show(y), r: "0.550", fill: ink })
				}),
			]
		}),
		...posts(near),
	)
}
