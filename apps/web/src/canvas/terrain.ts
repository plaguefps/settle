import type { HexFace } from "@settle/game-model"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { show } from "./board-geometry"

export type Terrain = HexFace["terrain"]

/** One thing drawn on a tile: where its foot stands, and its size. */
type Spot = readonly [x: number, y: number, size: number]

type Patch = { readonly d: string; readonly fill: string }

const patch = <M>(h: Html.H<M>, { d, fill }: Patch) => h.path.attrs({ d, fill })

type Outlined = Patch & { readonly line: string; readonly width: number }

/** A patch with a line round it. */
const outlined = <M>(h: Html.H<M>, { d, fill, line, width }: Outlined) =>
	h.path.attrs({
		d,
		fill,
		stroke: line,
		"stroke-width": show(width),
		"stroke-linejoin": "round",
		"stroke-linecap": "round",
	})

type Stroke = { readonly d: string; readonly color: string; readonly width: number }

const line = <M>(h: Html.H<M>, { d, color, width }: Stroke) =>
	outlined(h, { d, fill: "none", line: color, width })

const standing = <M>(h: Html.H<M>, [x, y, size]: Spot, art: ReadonlyArray<View.Content<M>>) =>
	h.g.attr("transform", `translate(${show(x)} ${show(y)}) scale(${show(size)})`).children(...art)

/** The shadow a thing throws, away from the sun on the left. */
const shade = <M>(h: Html.H<M>, color: string, rx: number) =>
	h.ellipse.attrs({
		cx: show(rx * 0.35),
		cy: "0",
		rx: show(rx),
		ry: show(rx * 0.36),
		fill: color,
		"fill-opacity": "0.4",
	})

const pine = "#123d2b"

const greens = [
	{ lit: "#4fae5b", dark: "#2c7d47" },
	{ lit: "#3d9a55", dark: "#226c40" },
	{ lit: "#6bbd5a", dark: "#38894a" },
] as const

const conifer = <M>(h: Html.H<M>, spot: Spot, index: number) => {
	const { lit, dark } = Array.getUnsafe(greens, index % greens.length)

	return standing(h, spot, [
		shade(h, pine, 12),
		outlined(h, { d: "M-2-6H2V1H-2Z", fill: "#7a4a2a", line: pine, width: 1.4 }),
		outlined(h, {
			d: "M0-36 7-25H4.500L10.500-14.500H7L13-4Q0 0-13-4L-7-14.500H-10.500L-4.500-25H-7Z",
			fill: lit,
			line: pine,
			width: 2,
		}),
		patch(h, {
			d: "M0-36 7-25H4.500L10.500-14.500H7L13-4Q7-2 1-2L3-13-1-14 2-24-1-25Z",
			fill: dark,
		}),
		line(h, {
			d: "M-1.500-31.500-4.500-26.800M-4.800-21-8-15.800M-7.500-11-10.500-5.500",
			color: "#b5e58a",
			width: 1.3,
		}),
	])
}

const forest = <M>(h: Html.H<M>) => [
	patch(h, { d: "M-52-60H52V60H-52Z", fill: "#2f7a48" }),
	patch(h, { d: "M-52 4Q-20-10 8 2T52-4V60H-52Z", fill: "#3b8c4e" }),
	...Array.map(
		[
			[-14, -31, 1],
			[14, -30, 0.95],
			[0, -23, 1.1],
			[-41, -14, 1.05],
			[41, -13, 1],
			[-26, -9, 1.15],
			[27, -8, 1.1],
			[-43, 13, 1],
			[43, 14, 1.1],
			[-30, 21, 1.05],
			[31, 23, 1],
			[-45, 38, 1],
			[45, 39, 0.95],
			[-15, 37, 1.1],
			[14, 38, 1.15],
			[-31, 47, 1.1],
			[31, 48, 1.1],
			[0, 52, 1.1],
			[-14, 63, 1],
			[16, 63, 1],
		] as const satisfies ReadonlyArray<Spot>,
		(spot, index) => conifer(h, spot, index),
	),
]

const meadow = "#2f6a24"

const tuft = <M>(h: Html.H<M>, spot: Spot, color: string) =>
	standing(h, spot, [
		line(h, { d: "M-3-3.500Q-2.500-1-1 0M0-5V0M3-3.500Q2.500-1 1 0", color, width: 1.3 }),
	])

const flower = <M>(h: Html.H<M>, spot: Spot, color: string) =>
	standing(h, spot, [
		...Array.map(
			[
				[-1.4, 0],
				[1.4, 0],
				[0, -1.4],
				[0, 1.4],
			] as const,
			([x, y]) => h.circle.attrs({ cx: show(x), cy: show(y), r: "1.2", fill: color }),
		),
		h.circle.attrs({ r: "0.9", fill: "#f0b429" }),
	])

type SheepInput = { readonly spot: Spot; readonly facing: 1 | -1 }

const sheep = <M>(h: Html.H<M>, { spot, facing }: SheepInput) => {
	const wool = "#46362f"

	return standing(h, spot, [
		shade(h, meadow, 13),
		h.g.attr("transform", `scale(${facing} 1)`).children(
			line(h, { d: "M-6-5V0M-2-5V0.500M4-5V0.500M7.500-5V0", color: wool, width: 2.4 }),
			outlined(h, {
				d: "M-9-4.500A4.200 4.200 0 0 1-12-11A4.400 4.400 0 0 1-8-17A5 5 0 0 1 0-19.500A5 5 0 0 1 8-17A4.400 4.400 0 0 1 11-10.500A4.200 4.200 0 0 1 8-4.500A5 5 0 0 1 0-3.500A5 5 0 0 1-9-4.500Z",
				fill: "#fffaf0",
				line: wool,
				width: 1.5,
			}),
			patch(h, {
				d: "M-9-5.300A4 4 0 0 1-11.300-9Q-4-6 10.300-9.500A3.700 3.700 0 0 1 7.700-5.300A5 5 0 0 1 0-4.300A5 5 0 0 1-9-5.300Z",
				fill: "#d9ccc6",
			}),
			line(h, {
				d: "M-6-13A2.200 2.200 0 0 1-2-13M0-9.500A2.200 2.200 0 0 1 4-9.500",
				color: "#cbbbb4",
				width: 1.1,
			}),
			// Its ears, its face, and the fleece on its brow.
			patch(h, {
				d: "M8-16Q3.500-17.500 4.500-13.800 6.500-12.500 9-14ZM15-16Q19.500-17.500 18.500-13.800 16.500-12.500 14-14Z",
				fill: wool,
			}),
			patch(h, {
				d: "M7.500-16Q11.500-19 15.500-16L15-9.500Q14-6.500 11.500-6.500 9-6.500 8-9.500Z",
				fill: wool,
			}),
			outlined(h, {
				d: "M7.500-15.500A2.800 2.800 0 0 1 9-19.500A3 3 0 0 1 14-19.500A2.800 2.800 0 0 1 15.500-15.500Q11.500-13.500 7.500-15.500Z",
				fill: "#fffaf0",
				line: wool,
				width: 1.1,
			}),
			h.circle.attrs({ cx: "9.900", cy: "-12", r: "1", fill: "#fffaf0" }),
			h.circle.attrs({ cx: "13.300", cy: "-12", r: "1", fill: "#fffaf0" }),
		),
	])
}

const pasture = <M>(h: Html.H<M>) => [
	patch(h, { d: "M-52-60H52V60H-52Z", fill: "#a5d85a" }),
	patch(h, { d: "M-52-22Q-22-38 8-28T52-30V60H-52Z", fill: "#8ccb4b" }),
	patch(h, { d: "M-52 10Q-18-10 14 4T52 0V60H-52Z", fill: "#79bb40" }),
	patch(h, { d: "M-52 42Q-20 26 10 38T52 34V60H-52Z", fill: "#67aa38" }),
	// A fence along the back.
	line(h, { d: "M-46-29Q0-45 46-29M-46-35Q0-51 46-35", color: "#5c3418", width: 4 }),
	line(h, { d: "M-46-29Q0-45 46-29M-46-35Q0-51 46-35", color: "#d29a5c", width: 1.9 }),
	...Array.map(
		[
			[-37, -28],
			[-19, -32.5],
			[0, -34],
			[19, -32.5],
			[37, -28],
		] as const,
		([x, y]) =>
			outlined(h, {
				d: `M${show(x - 2)} ${show(y)}V${show(y - 11)}L${show(x)} ${show(y - 13)} ${show(x + 2)} ${show(y - 11)}V${show(y)}Z`,
				fill: "#e3b070",
				line: "#5c3418",
				width: 1.2,
			}),
	),
	...Array.map(
		[
			[-41, 4, 1],
			[-8, -22, 1],
			[42, 6, 1],
			[-20, 25, 1],
			[4, 26, 1],
			[-41, 33, 1],
			[41, 31, 1],
			[14, 50, 1],
			[-12, 50, 1],
		] as const,
		spot => tuft(h, spot, "#3f8a2c"),
	),
	...Array.map(
		[
			[-46, 14, 1],
			[10, -23, 1],
			[45, -10, 1],
			[-5, 30, 1],
			[23, 41, 1],
			[-24, 43, 1],
			[3, 54, 1],
		] as const,
		(spot, index) => flower(h, spot, index % 2 === 0 ? "#ffffff" : "#ffb3cc"),
	),
	sheep(h, { spot: [-31, -5, 1], facing: -1 }),
	sheep(h, { spot: [31, -4, 1], facing: 1 }),
	sheep(h, { spot: [-28, 31, 1.05], facing: -1 }),
	sheep(h, { spot: [29, 29, 1.05], facing: 1 }),
	sheep(h, { spot: [-1, 50, 1.05], facing: 1 }),
]

const straw = "#8f560f"

/** The grains down one side of an ear, each tucked under the one above. */
const grains = (side: 1 | -1) =>
	Array.join(
		Array.map(
			[9, 4.5, 0, -4.5],
			y =>
				`M0 ${y}Q${side * 5.5} ${y - 0.5} ${side * 4.6} ${y - 6.5}Q${side * 0.6} ${y - 5} 0 ${y}Z`,
		),
		"",
	)

/** Three ears of wheat on their stalks. */
const wheat = <M>(h: Html.H<M>, spot: Spot) =>
	standing(
		h,
		spot,
		Array.map(
			[
				{ lean: -24, tall: -17 },
				{ lean: 24, tall: -17 },
				{ lean: 0, tall: -22 },
			],
			({ lean, tall }) =>
				h.g.attr("transform", `rotate(${lean})`).children(
					line(h, { d: `M0 1V${tall + 8}`, color: straw, width: 2.4 }),
					line(h, { d: `M0 1V${tall + 8}`, color: "#e9b03c", width: 1.1 }),
					h.g.attr("transform", `translate(0 ${tall})`).children(
						line(h, { d: "M0-7V-15M-3-8-5-14M3-8 5-14", color: straw, width: 0.9 }),
						outlined(h, { d: grains(-1), fill: "#ffd84f", line: straw, width: 1.1 }),
						outlined(h, { d: grains(1), fill: "#f0a92a", line: straw, width: 1.1 }),
						outlined(h, {
							d: "M0-4.500Q-3-8 0-12 3-8 0-4.500Z",
							fill: "#ffd84f",
							line: straw,
							width: 1.1,
						}),
					),
				),
		),
	)

const fields = <M>(h: Html.H<M>) => [
	patch(h, { d: "M-52-60H52V60H-52Z", fill: "#ffd765" }),
	// Every row stands on its own furrow, paler toward the back.
	...Array.flatMap([-31, -7, 17, 41, 65], (y, row) => [
		patch(h, {
			d: `M-54 ${y - 7}Q0 ${y - 13} 54 ${y - 7}V${y + 5}Q0 ${y - 1}-54 ${y + 5}Z`,
			fill: row < 2 ? "#e9ad3a" : "#d99a2b",
		}),
		...Array.map(row % 2 === 0 ? [-32, 0, 32] : [-48, -16, 16, 48], x =>
			wheat(h, [x, y - 2 + (x * x) / 600, 0.82]),
		),
	]),
]

const clays = [
	{ face: "#d9653f", light: "#f0916a" },
	{ face: "#c65433", light: "#e27d58" },
	{ face: "#e27a50", light: "#f7a582" },
	{ face: "#b8482c", light: "#d66d4a" },
] as const

/** Which clay each brick is, read across and then down. */
const firing = [0, 1, 0, 2, 1, 0, 3, 0, 2, 0, 1, 0, 0, 3, 1, 2, 0, 1, 0, 2, 3, 0, 1] as const

const leaf = <M>(h: Html.H<M>, spot: Spot, index: number) =>
	standing(h, spot, [
		outlined(h, {
			d: "M0 5Q-5 4-6-0.500-3-1-3.500-4.500-1-3.500 0-6 1-3.500 3.500-4.500 3-1 6-0.500 5 4 0 5Z",
			fill: index % 3 === 0 ? "#7cc254" : "#4d9c46",
			line: "#1f4a26",
			width: 1.2,
		}),
	])

const hills = <M>(h: Html.H<M>) => [
	patch(h, { d: "M-52-60H52V60H-52Z", fill: "#7c2f1d" }),
	...Array.flatMap(Array.range(0, 7), row => {
		const y = -60 + row * 15

		return Array.map(Array.range(0, 4), column => {
			const x = -65 + column * 26 + (row % 2) * 13

			const { face, light } = Array.getUnsafe(
				clays,
				Array.getUnsafe(firing, (row * 5 + column) % firing.length),
			)

			return h.g.children(
				h.rect.attrs({
					x: show(x + 1),
					y: show(y + 1),
					width: "24",
					height: "13",
					rx: "2",
					fill: face,
				}),
				line(h, { d: `M${x + 2.6} ${y + 11}V${y + 2.6}H${x + 22.5}`, color: light, width: 1.6 }),
				line(h, { d: `M${x + 5} ${y + 12.6}H${x + 23.6}V${y + 5}`, color: "#8d3520", width: 1.2 }),
				...((row + column) % 3 === 0
					? [
							line(h, {
								d: `M${x + 8} ${y + 7.5}h4M${x + 16} ${y + 5.5}h2`,
								color: "#9c3d25",
								width: 1.2,
							}),
						]
					: []),
			)
		})
	}),
	// Ivy, down from one corner and up from the other.
	line(h, {
		d: "M50-34Q38-26 41-14T35 4M-50 34Q-37 31-35 42T-20 52",
		color: "#1f4a26",
		width: 1.8,
	}),
	...Array.map(
		[
			[47, -30, 1.1],
			[39, -27, 1],
			[45, -20, 1.15],
			[37, -16, 0.9],
			[43, -9, 1.05],
			[36, -3, 0.9],
			[35, 6, 0.75],
			[-47, 31, 1.1],
			[-40, 27, 0.8],
			[-39, 35, 1.1],
			[-32, 40, 0.95],
			[-37, 45, 1.1],
			[-27, 47, 1.05],
			[-19, 52, 0.85],
		] as const satisfies ReadonlyArray<Spot>,
		(spot, index) => leaf(h, spot, index),
	),
]

const slate = "#2c3448"

/** The faces of a mountain, from the sunny side round to the shadow. */
const rock = { bright: "#c3cde0", lit: "#a9b5cd", mid: "#7f8caa", dark: "#606c8a" } as const

const snow = { lit: "#ffffff", dark: "#c6d5ee" } as const

/** A mountain with one high summit. */
const summit = <M>(h: Html.H<M>, spot: Spot) =>
	standing(h, spot, [
		outlined(h, {
			d: "M-34 4-25-14-20-17-13-33-8-37 0-54 6-43 11-39 17-24 23-19 35 4",
			fill: rock.lit,
			line: slate,
			width: 2,
		}),
		patch(h, { d: "M-13-33-20-17-25-14-33 3H-24L-16-10-12-14-9-24Z", fill: rock.bright }),
		patch(h, {
			d: "M0-54 6-43 11-39 17-24 23-19 34.500 3.500H6L10-10 2-19 6-31-1-42Z",
			fill: rock.dark,
		}),
		patch(h, { d: "M6-31 2-19 10-10 6 4H18L15-8 19-13 11-21 12-29Z", fill: rock.mid }),
		line(h, { d: "M-6-16-2-9-6-1M-14-2-11 2", color: rock.mid, width: 1.4 }),
		patch(h, {
			d: "M0-54 6-43 11-39 14.500-30 10-33 6-25 1-33-3-23-7-30-14-29.500-13-33-8-37Z",
			fill: snow.lit,
		}),
		patch(h, {
			d: "M0-54 6-43 11-39 14.500-30 10-33 6-25 3-30 4-37-1-42Z",
			fill: snow.dark,
		}),
	])

/** A mountain with a lower peak on its sunny shoulder. */
const twinPeaks = <M>(h: Html.H<M>, spot: Spot) =>
	standing(h, spot, [
		outlined(h, {
			d: "M-30 4-22-14-16-19-11-33-5-27 3-47 9-36 13-33 18-17 23-12 30 4",
			fill: rock.lit,
			line: slate,
			width: 2,
		}),
		patch(h, { d: "M-11-33-16-19-22-14-29 3H-20L-14-9-9-13-8-22Z", fill: rock.bright }),
		patch(h, {
			d: "M3-47 9-36 13-33 18-17 23-12 29.500 3.500H7L11-9 4-17 7-27 2-36Z",
			fill: rock.dark,
		}),
		patch(h, {
			d: "M-11-33-5-27-2-20-5-12-9-17-8-24ZM7-27 4-17 11-9 7 4H16L15-7 18-11 12-18Z",
			fill: rock.mid,
		}),
		line(h, { d: "M0-12-3-5 0 1M-14-3-12 1", color: rock.mid, width: 1.4 }),
		patch(h, {
			d: "M3-47 9-36 13-33 15-26.500 10-29 7-22 3-28-1-21-3.500-24-5-27ZM-11-33-5-27-6-23-9-26-13.500-25Z",
			fill: snow.lit,
		}),
		patch(h, {
			d: "M3-47 9-36 13-33 15-26.500 10-29 7-22 5-26 6-32 2-36Z",
			fill: snow.dark,
		}),
	])

/** A bare hill at the mountains' feet. */
const foothill = <M>(h: Html.H<M>, spot: Spot) =>
	standing(h, spot, [
		outlined(h, {
			d: "M-26 5-19-8-12-11-6-20 2-23 9-16 15-13 26 5",
			fill: rock.lit,
			line: slate,
			width: 2,
		}),
		patch(h, { d: "M-6-20-12-11-19-8-25 4H-15L-10-5-5-9Z", fill: rock.bright }),
		patch(h, { d: "M2-23 9-16 15-13 25.500 4.500H6L9-5 2-10 4-17Z", fill: rock.dark }),
		line(h, { d: "M-3-6-6 0M13-6 16 0", color: "#7683a1", width: 1.4 }),
	])

const fallenStone = <M>(h: Html.H<M>, spot: Spot) =>
	standing(h, spot, [
		shade(h, slate, 8),
		outlined(h, {
			d: "M-7 0-6-5-2-8 3-7 7-3 7 0Z",
			fill: "#8f9bb7",
			line: slate,
			width: 1.5,
		}),
		patch(h, { d: "M-6-5-2-8 3-7 0-4Z", fill: rock.bright }),
		patch(h, { d: "M3-7 7-3 7 0H2L0-4Z", fill: rock.dark }),
	])

const mountains = <M>(h: Html.H<M>) => [
	patch(h, { d: "M-52-60H52V60H-52Z", fill: "#93a1bd" }),
	// A far ridge.
	patch(h, {
		d: "M-52-22-40-34-30-26-18-44-8-34 2-50 14-36 24-46 36-30 44-36 52-26V20H-52Z",
		fill: "#a9b7d0",
	}),
	summit(h, [1, -9, 0.9]),
	twinPeaks(h, [-35, 10, 1]),
	summit(h, [36, 11, 0.92]),
	// Broken slopes, over the feet of the back row.
	patch(h, {
		d: "M-52 5-45 11-37 3-27 13-19 7-8 17 2 9 12 17 21 7 29 14 38 4 46 12 52 6V60H-52Z",
		fill: "#7986a4",
	}),
	patch(h, {
		d: "M-52 5-45 11-50 30H-52ZM-37 3-27 13-32 30-44 22ZM-19 7-8 17-12 34-26 24ZM2 9 12 17 8 34-4 24ZM21 7 29 14 26 34 14 24ZM38 4 46 12 44 34 32 22Z",
		fill: "#8f9cb8",
	}),
	foothill(h, [-3, 44, 1.05]),
	summit(h, [-34, 50, 0.86]),
	twinPeaks(h, [33, 50, 0.92]),
	patch(h, { d: "M-52 47-36 43-18 48 0 44 20 49 38 43 52 47V60H-52Z", fill: "#8290ae" }),
	patch(h, { d: "M-52 53Q-20 47 6 53T52 52V60H-52Z", fill: "#9aa7c1" }),
	fallenStone(h, [-9, 54, 0.75]),
	fallenStone(h, [8, 51, 0.95]),
]

const dune = "#8a5a22"

const cactus = <M>(h: Html.H<M>, spot: Spot) => {
	const limbs = "M0 0V-25M0-9H-8V-17M0-13H8V-21"

	return standing(h, spot, [
		shade(h, dune, 13),
		line(h, { d: limbs, color: "#17422d", width: 8.4 }),
		line(h, { d: limbs, color: "#35874c", width: 5.6 }),
		line(h, { d: "M-1.400-1V-25M-9.400-11V-17M6.600-14V-21", color: "#7cc565", width: 1.5 }),
		h.circle.attrs({
			cy: "-29",
			r: "2.400",
			fill: "#ff7d9c",
			stroke: "#17422d",
			"stroke-width": "1",
		}),
	])
}

const boulder = <M>(h: Html.H<M>, spot: Spot) =>
	standing(h, spot, [
		shade(h, dune, 9),
		outlined(h, {
			d: "M-8 1-7-5-2-8 4-7 8-2 8 1Q0 3-8 1Z",
			fill: "#c08a55",
			line: "#5f3a18",
			width: 1.4,
		}),
		patch(h, { d: "M-7-5-2-8 4-7 1-4-5-3Z", fill: "#e8b983" }),
	])

const desert = <M>(h: Html.H<M>) => [
	patch(h, { d: "M-52-60H52V60H-52Z", fill: "#fbe0a0" }),
	patch(h, { d: "M-52-26Q-28-44-4-32 18-20 52-36V60H-52Z", fill: "#f2cd80" }),
	patch(h, { d: "M-4-32Q18-20 52-36V-18Q20-8-4-32Z", fill: "#dba956" }),
	patch(h, { d: "M-52 6Q-20 14 4-4 24-16 52-6V60H-52Z", fill: "#f7d78f" }),
	patch(h, { d: "M4-4Q24-16 52-6V14Q22 14 4-4Z", fill: "#e2b260" }),
	patch(h, { d: "M-52 30Q-30 14-8 26 16 40 52 26V60H-52Z", fill: "#f0c878" }),
	patch(h, { d: "M-8 26Q16 40 52 26V42Q14 52-8 26Z", fill: "#d9a44f" }),
	line(h, {
		d: "M-44-14Q-34-20-24-15M-36-7Q-28-12-20-8M-46 40Q-36 34-26 39M-34 47Q-26 42-17 46M-8 9Q2 4 11 9",
		color: "#d6a552",
		width: 1.5,
	}),
	boulder(h, [22, -27, 0.9]),
	cactus(h, [-23, 17, 1.25]),
	cactus(h, [10, -12, 0.7]),
	boulder(h, [-37, 25, 1]),
	boulder(h, [6, 44, 1.1]),
]

const drawings = { forest, pasture, fields, hills, mountains, desert } as const

const terrains = ["forest", "pasture", "fields", "hills", "mountains", "desert"] as const

/** The id a terrain's drawing is kept under. */
export const terrainId = (terrain: Terrain) => `terrain-${terrain}`

/** Every terrain drawn once, for a board's `defs`. Its tiles all point at these. */
export const terrainArt = <M>(h: Html.H<M>) =>
	Array.map(terrains, terrain => h.g.id(terrainId(terrain)).children(...drawings[terrain](h)))
