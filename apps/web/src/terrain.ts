import type { Message } from "./message"
import type { HexFace } from "@settle/game-model"
import type { HtmlBuilder } from "foldkit/html"
import { Array } from "effect"
import { artwork, artworkSvg, artworkView, type Artwork } from "./terrain-art"

type Terrain = HexFace["terrain"]

const palettes = {
	forest: { base: "#527b4d", dark: "#244f43", light: "#86aa5a" },
	pasture: { base: "#a9bd75", dark: "#7c9e61", light: "#d4df9b" },
	fields: { base: "#dcb561", dark: "#bb873f", light: "#f3d68b" },
	hills: { base: "#bd795c", dark: "#965840", light: "#dfaa7b" },
	mountains: { base: "#81929a", dark: "#526976", light: "#c5cecb" },
	desert: { base: "#e1c38c", dark: "#c6a16a", light: "#f3dfa8" },
} satisfies Record<
	Terrain,
	{ readonly base: string; readonly dark: string; readonly light: string }
>

const terrainPoints =
	"0,-58 50.22947341949744,-29 50.22947341949744,29 0,58 -50.22947341949744,29 -50.22947341949744,-29"

const scattered = ({
	seed,
	count,
	width,
	height,
	scale,
	spread,
}: {
	readonly seed: number
	readonly count: number
	readonly width: number
	readonly height: number
	readonly scale: number
	readonly spread: number
}) => {
	const values = Array.scan(
		Array.range(1, count * 3),
		seed,
		previous => (previous * 1664525 + 1013904223) >>> 0,
	)

	// Each of the count points consumes three samples from the count * 3 generated values.
	const sample = (index: number) => Array.getUnsafe(values, index + 1) / 4294967296

	return Array.makeBy(count, i => ({
		x: sample(i * 3) * width - width / 2,
		y: sample(i * 3 + 1) * height - height / 2,
		scale: scale + sample(i * 3 + 2) * spread,
	}))
}

const forestClusters = scattered({
	seed: 89,
	count: 43,
	width: 114,
	height: 122,
	scale: 0.55,
	spread: 0.55,
})

const grassTufts = scattered({
	seed: 90,
	count: 30,
	width: 110,
	height: 116,
	scale: 0.6,
	spread: 0.5,
})

const sand = scattered({ seed: 94, count: 14, width: 90, height: 102, scale: 1, spread: 0 })

const hillPositions = [
	[-24, -30, 1],
	[19, -20, 1.15],
	[-35, 6, 0.9],
	[1, 9, 1.1],
	[33, 28, 1],
	[-15, 40, 1.2],
] as const

const mountainPositions = [
	[-28, -29, 0.9],
	[15, -27, 1.1],
	[-35, 13, 0.85],
	[1, 14, 1.3],
	[34, 29, 0.95],
	[-18, 49, 0.9],
] as const

const terrainArtwork = ({
	terrain,
	clipId,
}: {
	readonly terrain: Terrain
	readonly clipId: string
}) => {
	const h = artwork
	const art = palettes[terrain]
	const path = (d: string, fill: string) => h.path([h.D(d), h.Fill(fill)], [])

	const line = (d: string, color: string, width: number) =>
		h.path(
			[
				h.D(d),
				h.Fill("none"),
				h.Stroke(color),
				h.StrokeWidth(String(width)),
				h.StrokeLinecap("round"),
				h.StrokeLinejoin("round"),
			],
			[],
		)

	const ellipse = (x: number, y: number, rx: number, ry: number, fill: string) =>
		h.ellipse(
			[h.Cx(String(x)), h.Cy(String(y)), h.Rx(String(rx)), h.Ry(String(ry)), h.Fill(fill)],
			[],
		)

	const at = (x: number, y: number, scale: number, children: readonly Artwork[]) =>
		h.g([h.Transform(`translate(${x} ${y}) scale(${scale})`)], children)

	const scenery = {
		forest: () =>
			Array.map(forestClusters, (p, i) =>
				at(p.x, p.y, p.scale, [
					ellipse(1, 5, 8.8, 5.5, "#234c3b"),
					path(
						"M-9 0Q-13 -6 -7 -10Q-8 -17 -1 -17Q5 -22 9 -14Q17 -11 11 -5Q16 1 9 4Q1 8 -9 0Z",
						// The nonnegative array index modulo three stays inside this three-color palette.
						Array.getUnsafe(["#376844", "#477c48", "#608c4b"], i % 3),
					),
					h.g(
						[h.Opacity(".65")],
						[path("M-8 -8Q-8 -15 -2 -14Q3 -20 7 -13L4 -10 -1 -11 -3 -6Z", "#93b366")],
					),
				]),
			),
		pasture: () => [
			path("M-58 8Q-13 -17 59 8L59 14Q-12 -9 -58 14Z", "#d5df9d"),
			...Array.map(grassTufts, p =>
				at(p.x, p.y, p.scale, [
					line("M-3 3Q-4 -2 -7 -3M0 3Q-1 -5 1 -7M3 3Q4 -1 7 -3", "#5f874d", 1),
				]),
			),
			...Array.map(
				[
					[-25, -24],
					[22, -10],
					[-21, 29],
					[25, 36],
				] as const,
				([x, y]) =>
					at(x, y, 0.75, [
						ellipse(1, 3, 6, 3, "#72905b"),
						ellipse(0, 0, 6, 4, "#f2f0d5"),
						ellipse(5, 1, 2.2, 2.8, "#4a6251"),
					]),
			),
		],
		fields: () => [
			path("M-65 -34Q-7 -58 61 -26L61 -8Q-8 -37 -65 -18Z", "#f0d17e"),
			path("M-65 -4Q-10 -28 61 4L61 24Q-8 -7 -65 14Z", "#e8c16a"),
			path("M-65 29Q-8 1 61 36L61 58Q-8 23 -65 47Z", "#f4d58a"),
			...Array.map(Array.range(0, 17), i => {
				const y = -44 + i * 6

				return line(`M-58 ${y}Q-10 ${y - 24} 58 ${y + 6}`, "#a97c37", 0.45)
			}),
			...Array.map(
				[
					[-21, -28, 0.8],
					[25, -19, 0.6],
					[-29, 12, 0.7],
					[24, 30, 0.9],
					[-3, 45, 0.65],
				] as const,
				([x, y, scale]) =>
					at(x, y, scale, [
						line("M0 9V-9M0 0L-5 -4M0 -4L-5 -8M0 0L5 -4M0 -4L5 -8", "#fcdf93", 1.7),
					]),
			),
		],
		hills: () =>
			Array.map(hillPositions, ([x, y, scale]) =>
				at(x, y, scale, [
					path("M-29 13Q-17 -12 -1 -17Q15 -19 29 13Z", "#a45f48"),
					path("M-29 13Q-16 -13 -1 -17Q6 -15 9 -8Q-6 -9 -11 0L-15 13Z", "#d89c70"),
					line("M-17 6Q-11 -6 -3 -8M-8 10Q-4 -1 2 -2M7 10L10 2", "#b87a56", 0.8),
				]),
			),
		mountains: () =>
			Array.map(mountainPositions, ([x, y, scale]) =>
				at(x, y, scale, [
					path("M-25 18L-10 -6 0 -24 14 -5 27 18Z", "#526976"),
					path("M-25 18L-10 -6 0 -24 -3 -3 -10 2 -12 12Z", "#a9b8ba"),
					path("M0 -24L10 -11 5 -13 3 -7 -1 -12 -6 -9Z", "#e1e2d0"),
					line("M1 -10L5 0 2 6 10 15M-12 8L-5 2", "#718790", 1),
				]),
			),
		desert: () => [
			...Array.flatMap(Array.range(0, 4), i => {
				const y = -45 + i * 23

				return [
					path(
						`M-65 ${y + 13}Q-28 ${y - 16} 0 ${y}T65 ${y - 3}L65 ${y + 5}Q30 ${y + 17} 0 ${y + 8}T-65 ${y + 20}Z`,
						"#edce94",
					),
					line(`M-65 ${y + 13}Q-28 ${y - 16} 0 ${y}T65 ${y - 3}`, "#f6e2b1", 1),
				]
			}),
			at(26, 21, 0.8, [
				path("M-2 10V-12Q0 -17 2 -12V-2H7V-8Q9 -11 10 -8V1Q10 3 2 3V10Z", "#78845a"),
				line("M-1 -10V8", "#abb578", 0.7),
			]),
			...Array.map(sand, p => ellipse(p.x, p.y, 1.2, 0.65, "#b89867")),
		],
	} satisfies Record<Terrain, () => readonly Artwork[]>

	return h.g(
		[h.DataAttribute("terrain", terrain)],
		[
			h.defs([], [h.clipPath([h.Id(clipId)], [h.polygon([h.Points(terrainPoints)], [])])]),
			h.g(
				[h.ClipPath(`url(#${clipId})`)],
				[
					h.polygon(
						[h.DataAttribute("layer", "ground"), h.Points(terrainPoints), h.Fill(art.base)],
						[],
					),
					h.g(
						[h.DataAttribute("layer", "contours")],
						[
							h.g([h.Opacity(".17")], [path("M-60 -20Q-31 -37 2 -14T60 -24V65H-60Z", art.dark)]),
							h.g([h.Opacity(".22")], [path("M-60 28Q-10 2 25 28T60 18V65H-60Z", art.light)]),
						],
					),
					h.g([h.DataAttribute("layer", "scenery")], scenery[terrain]()),
				],
			),
			h.polygon(
				[
					h.DataAttribute("layer", "rim"),
					h.Points(terrainPoints),
					h.Fill("none"),
					h.Stroke("#415c50"),
					h.StrokeOpacity(".5"),
					h.StrokeWidth(".9"),
				],
				[],
			),
		],
	)
}

export const terrainView = ({
	terrain,
	clipId,
	h,
}: {
	readonly terrain: Terrain
	readonly clipId: string
	readonly h: HtmlBuilder<Message>
}) => artworkView({ art: terrainArtwork({ terrain, clipId }), h })

export const terrainSvg = (terrain: Terrain) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="-60 -60 120 120">${artworkSvg(terrainArtwork({ terrain, clipId: `texture-${terrain}` }))}</svg>`
