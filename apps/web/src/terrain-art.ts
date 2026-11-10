import type { Html, HtmlBuilder } from "foldkit/html"
import { Array, String as Str, pipe } from "effect"

export type ArtworkAttribute = readonly [
	(
		| "d"
		| "fill"
		| "stroke"
		| "stroke-width"
		| "stroke-linecap"
		| "stroke-linejoin"
		| "cx"
		| "cy"
		| "rx"
		| "ry"
		| "transform"
		| "opacity"
		| "id"
		| "points"
		| "clip-path"
		| "stroke-opacity"
		| "fill-opacity"
		| "data-terrain"
		| "data-layer"
	),
	string,
]

export interface Artwork {
	readonly tag: "g" | "path" | "ellipse" | "polygon" | "defs" | "clipPath"
	readonly attributes: readonly ArtworkAttribute[]
	readonly children: readonly Artwork[]
}

const attribute =
	(name: ArtworkAttribute[0]) =>
	(value: string): ArtworkAttribute => [name, value]

const node =
	(tag: Artwork["tag"]) =>
	(attributes: readonly ArtworkAttribute[], children: readonly Artwork[]): Artwork => ({
		tag,
		attributes,
		children,
	})

export const artwork = {
	g: node("g"),
	path: node("path"),
	ellipse: node("ellipse"),
	polygon: node("polygon"),
	defs: node("defs"),
	clipPath: node("clipPath"),
	D: attribute("d"),
	Fill: attribute("fill"),
	Stroke: attribute("stroke"),
	StrokeWidth: attribute("stroke-width"),
	StrokeLinecap: attribute("stroke-linecap"),
	StrokeLinejoin: attribute("stroke-linejoin"),
	Cx: attribute("cx"),
	Cy: attribute("cy"),
	Rx: attribute("rx"),
	Ry: attribute("ry"),
	Transform: attribute("transform"),
	Opacity: attribute("opacity"),
	Id: attribute("id"),
	Points: attribute("points"),
	ClipPath: attribute("clip-path"),
	StrokeOpacity: attribute("stroke-opacity"),
	FillOpacity: attribute("fill-opacity"),
	DataAttribute: (name: "terrain" | "layer", value: string): ArtworkAttribute => [
		`data-${name}`,
		value,
	],
}

export const artworkView = <Message>({
	art,
	h,
}: {
	readonly art: Artwork
	readonly h: HtmlBuilder<Message>
}): Html => {
	const attributes = {
		d: h.D,
		fill: h.Fill,
		stroke: h.Stroke,
		"stroke-width": h.StrokeWidth,
		"stroke-linecap": h.StrokeLinecap,
		"stroke-linejoin": h.StrokeLinejoin,
		cx: h.Cx,
		cy: h.Cy,
		rx: h.Rx,
		ry: h.Ry,
		transform: h.Transform,
		opacity: h.Opacity,
		id: h.Id,
		points: h.Points,
		"clip-path": h.ClipPath,
		"stroke-opacity": h.StrokeOpacity,
		"fill-opacity": h.FillOpacity,
		"data-terrain": (value: string) => h.DataAttribute("terrain", value),
		"data-layer": (value: string) => h.DataAttribute("layer", value),
	}

	const elements = {
		g: h.g,
		path: h.path,
		ellipse: h.ellipse,
		polygon: h.polygon,
		defs: h.defs,
		clipPath: h.clipPath,
	}

	return elements[art.tag](
		Array.map(art.attributes, ([name, value]) => attributes[name](value)),
		Array.map(art.children, child => artworkView({ art: child, h })),
	)
}

const escapeAttribute = (value: string) =>
	pipe(
		value,
		Str.replaceAll("&", "&amp;"),
		Str.replaceAll('"', "&quot;"),
		Str.replaceAll("<", "&lt;"),
	)

export const artworkSvg = (art: Artwork): string =>
	`<${art.tag}${pipe(
		art.attributes,
		Array.map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`),
		Array.join(""),
	)}>${pipe(art.children, Array.map(artworkSvg), Array.join(""))}</${art.tag}>`
