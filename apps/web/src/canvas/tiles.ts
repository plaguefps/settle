import type { Html } from "effect/ui/html"
import { type Terrain, terrainId } from "./terrain"

/** One tile's outline round its middle, a little larger than its place, so the scale that sets it down leaves a seam. */
export const hexPath = "M0-60 51.960-30V30L0 60-51.960 30V-30z"

const rim = (d: string, stroke: string, opacity: string) =>
	({
		d,
		stroke,
		fill: "none",
		"stroke-width": "3",
		"stroke-opacity": opacity,
		"stroke-linejoin": "round",
	}) as const

/** A terrain as it lies on its tile, for a parent that clips it to `hexPath` and keeps `terrainArt` in its `defs`. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a drawing, called with the parent's h as every view is.
export const scenery = <M>(h: Html.H<M>, terrain: Terrain) => [
	h.use.attr("href", `#${terrainId(terrain)}`),
	// The card's edge: lit from the upper left, and dark on the far side.
	h.path.attrs(rim("M0 60-51.960 30V-30L0-60", "#ffffff", "0.4")),
	h.path.attrs(rim("M0-60 51.960-30V30L0 60", "#2b1420", "0.32")),
]
