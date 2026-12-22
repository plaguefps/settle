import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { cn } from "../lib/cn"
import { type Point, show } from "./board-geometry"

type DustInput = {
	readonly at: Point
	/** Half of what struck the ground there, along the way it lies. */
	readonly reach: Point
	/** Whether the dust flies out on both long sides, or only on the one nearest the player. */
	readonly bothSides: boolean
}

/** Which way each puff goes: along the piece, out from it, and how big it is. */
const puffs = [
	{ along: -1, out: 0, size: 8 },
	{ along: -0.62, out: 7, size: 7 },
	{ along: -0.2, out: 10, size: 5.5 },
	{ along: 0.24, out: 9, size: 6.5 },
	{ along: 0.68, out: 7, size: 6 },
	{ along: 1, out: 0, size: 7.5 },
] as const

/** What a piece kicks up as it strikes the ground. Nothing is left of it afterwards. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const dust = <M>(h: Html.H<M>, { at, reach, bothSides }: DustInput) => {
	const length = Math.hypot(reach.x, reach.y)
	const way = { x: reach.x / length, y: reach.y / length }

	return h.g
		.attrs({ "data-slot": "board-dust", transform: `translate(${show(at.x)} ${show(at.y)})` })
		.children(
			...Array.map(puffs, ({ along, out, size }, index) => {
				const side = bothSides && index % 2 === 0 ? -out : out

				/** A place this far along the piece and out from it. */
				const spot = (u: number, v: number) => ({
					x: way.x * u - way.y * v,
					y: way.y * u + way.x * v,
				})

				const from = spot(along * length * 0.7, side * 0.5)
				const move = spot(along * (length * 0.45 + 8), side * 1.2)

				return h.circle
					.class(cn("on-middle animate-puff opacity-0"))
					.attrs({ cx: show(from.x), cy: show(from.y), r: String(size), fill: "#fff3d2" })
					.style({
						animationDelay: `${(index % 3) * 190}ms`,
						"--puff-x": `${show(move.x)}px`,
						"--puff-y": `${show(move.y)}px`,
					})
			}),
		)
}
