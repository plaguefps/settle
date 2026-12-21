import type { HexFace } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { type Point, show } from "./board-geometry"

type Terrain = HexFace["terrain"]

/** A steady number from 0 to 1, so one island always has the same trees and hills. */
const noise = (seed: number) => {
	const value = Math.sin(seed * 12.9898 + 4.137) * 43758.5453

	return value - Math.floor(value)
}

/** A closed curve through every point. */
const smooth = (points: ReadonlyArray<Point>) => {
	const at = (index: number) => Array.getUnsafe(points, (index + points.length) % points.length)
	const start = at(0)

	return `M${show(start.x)} ${show(start.y)}${Array.join(
		Array.map(points, (point, index) => {
			const before = at(index - 1)
			const next = at(index + 1)
			const after = at(index + 2)

			return `C${show(point.x + (next.x - before.x) / 6)} ${show(point.y + (next.y - before.y) / 6)} ${show(next.x - (after.x - point.x) / 6)} ${show(next.y - (after.y - point.y) / 6)} ${show(next.x)} ${show(next.y)}`
		}),
		"",
	)}Z`
}

type BlobInput = { readonly at: Point; readonly radius: number; readonly seed: number }

/** An uneven round outline, such as a contour line. */
const blob = ({ at, radius, seed }: BlobInput) =>
	smooth(
		Array.makeBy(9, index => {
			const angle = (index / 9) * Math.PI * 2
			const reach = radius * (0.8 + noise(seed + index) * 0.36)

			return { x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach * 0.86 }
		}),
	)

/** The flat colour under each terrain's drawing. */
export const ground = {
	forest: "#3b8a5f",
	pasture: "#a3cf72",
	fields: "#f3c54d",
	hills: "#dd8a5a",
	mountains: "#98a1b7",
	desert: "#eed59a",
} as const satisfies Record<Terrain, string>

const canopy = [
	{ x: -30, y: -20 },
	{ x: -13, y: -36 },
	{ x: 7, y: -30 },
	{ x: 24, y: -26 },
	{ x: 37, y: -9 },
	{ x: -40, y: 1 },
	{ x: -22, y: -5 },
	{ x: -2, y: -14 },
	{ x: 17, y: -10 },
	{ x: 38, y: 11 },
	{ x: -36, y: 21 },
	{ x: 29, y: 26 },
	{ x: -20, y: 36 },
	{ x: 11, y: 44 },
	{ x: -4, y: -47 },
] as const satisfies ReadonlyArray<Point>

/** Each terrain as a map would draw it from above, round the number at its middle. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const symbols = <M>(h: Html.H<M>, terrain: Terrain, seed: number) => {
	switch (terrain) {
		case "forest":
			return Array.flatMap(canopy, ({ x, y }, index) => {
				const r = 7.5 + noise(seed + index) * 3.5

				return [
					h.circle.attrs({ cx: show(x + 1.5), cy: show(y + 2.5), r: show(r), fill: "#1d5a3b" }),
					h.circle.attrs({ cx: show(x), cy: show(y), r: show(r), fill: "#2a7049" }),
					h.circle.attrs({ cx: show(x - 2), cy: show(y - 2.5), r: show(r * 0.5), fill: "#4b9c6c" }),
				]
			})
		case "mountains":
			return Array.map(
				[
					{ radius: 47, fill: "#a9b1c4" },
					{ radius: 37, fill: "#bcc3d2" },
					{ radius: 28, fill: "#d2d7e2" },
					{ radius: 18, fill: "#ffffff" },
				],
				({ radius, fill }, index) =>
					h.path.attrs({
						d: blob({
							at: { x: index * -1.5, y: -6 - index * 7 },
							radius,
							seed: seed + index * 0.05,
						}),
						fill,
						stroke: "#6d7790",
						"stroke-opacity": "0.45",
						"stroke-width": "1",
					}),
			)
		case "hills":
			return Array.flatMap(
				[
					{ x: -17, y: -17, seed: 5 },
					{ x: 22, y: 14, seed: 14 },
				],
				hill =>
					Array.map(
						[
							{ radius: 29, fill: "#cf7747" },
							{ radius: 20, fill: "#c0653a" },
							{ radius: 11, fill: "#ab532d" },
						],
						({ radius, fill }) =>
							h.path.attrs({
								d: blob({ at: hill, radius, seed: seed + hill.seed }),
								fill,
								stroke: "#8b3f1e",
								"stroke-opacity": "0.35",
								"stroke-width": "1",
							}),
					),
			)
		case "fields":
			return [
				h.path.attrs({ d: "M-60-60H12L-14 60H-60z", fill: "#eab536" }),
				...Array.makeBy(9, index =>
					h.line.attrs({
						x1: String(-58 + index * 9),
						y1: "-60",
						x2: String(-84 + index * 9),
						y2: "60",
						stroke: "#c98e17",
						"stroke-width": "2",
						"stroke-opacity": "0.75",
					}),
				),
				...Array.makeBy(13, index =>
					h.line.attrs({
						x1: show(12 - index * 2),
						y1: String(-56 + index * 9),
						x2: "60",
						y2: String(-72 + index * 9),
						stroke: "#d79f25",
						"stroke-width": "2",
						"stroke-opacity": "0.75",
					}),
				),
			]
		case "pasture":
			return [
				h.path.attrs({ d: "M-60-10 10-26 60-60H-60z", fill: "#93c360" }),
				h.path.attrs({
					d: "M-60-10 10-26 62-62M10-26 30 60",
					stroke: "#5f9238",
					"stroke-width": "4",
					"stroke-dasharray": "0 5.500",
					"stroke-linecap": "round",
					fill: "none",
				}),
				...Array.map(
					[
						{ x: -24, y: -32 },
						{ x: -8, y: -39 },
						{ x: -33, y: 14 },
						{ x: -22, y: 27 },
						{ x: 37, y: -10 },
						{ x: 3, y: 40 },
						{ x: 40, y: 18 },
					],
					({ x, y }) =>
						h.g.children(
							h.ellipse.attrs({
								cx: String(x),
								cy: String(y),
								rx: "4.600",
								ry: "3.400",
								fill: "#ffffff",
							}),
							h.circle.attrs({ cx: String(x + 4.5), cy: String(y), r: "1.800", fill: "#334b22" }),
						),
				),
			]
		case "desert":
			return Array.map(
				[
					"M-44-14q14-12 28 0t28 0 28 0",
					"M-34-32q12-10 24 0t24 0",
					"M-40 22q13-11 26 0t26 0 26 0",
					"M-22 40q11-9 22 0t22 0",
				],
				d =>
					h.path.attrs({
						d,
						fill: "none",
						stroke: "#cfae66",
						"stroke-width": "2.500",
						"stroke-linecap": "round",
					}),
			)
	}
}

/** One tile's outline round its middle, a little larger than its place, so the scale that sets it down leaves a seam. */
export const hexPath = "M0-60 51.960-30V30L0 60-51.960 30V-30z"
