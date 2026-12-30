import type { Html } from "effect/ui/html"
import { Array, Option } from "effect"
import { achievementPicture } from "../../art/achievements"
import { type Category, type Tier, tiers } from "../../lib/achievements"
import { cn } from "../../lib/cn"

/** What a badge's rim is made of: painted wood for one that is earned once. */
export type Rim = Tier | "wood"

const ink = "#2b1420"

/** Each rim, lit from the upper left: its face, its shaded side and its edge of light. */
const metals = {
	bronze: { face: "#dc935a", low: "#a65c2b", light: "#f6c096" },
	silver: { face: "#d5dce8", low: "#93a0b8", light: "#ffffff" },
	gold: { face: "#ffcf45", low: "#d98d1a", light: "#fff0ae" },
	platinum: { face: "#e6defc", low: "#8d7fd0", light: "#ffffff" },
	diamond: { face: "#7fe3f7", low: "#2b9fcf", light: "#eafcff" },
	wood: { face: "#fff3d6", low: "#d9bf90", light: "#ffffff" },
} as const satisfies {
	readonly [Name in Rim]: { readonly face: string; readonly low: string; readonly light: string }
}

const outer = "M50 5 94.2 30.5V81.5L50 107 5.8 81.5V30.5Z"

const inner = "M50 15.5 85.1 35.8V76.2L50 96.5 14.9 76.2V35.8Z"

const star = "M0-6.4 1.9-2.6 6.1-2 3 1 3.8 5.2 0 3.2-3.8 5.2-3 1-6.1-2-1.9-2.6Z"

/** Where the stars of a tier lie along the two lower edges of the rim. */
const starsOf = (rim: Rim) => {
	const reached = Array.take(
		tiers,
		Array.findFirstIndex(tiers, tier => tier === rim).pipe(
			Option.match({ onNone: () => 0, onSome: index => index + 1 }),
		),
	)

	return Array.map(reached, (_, index) => {
		const x = (index - (reached.length - 1) / 2) * 13.5

		return `translate(${50 + x} ${103 - 0.577 * Math.abs(x)})`
	})
}

type BadgeInput<M> = {
	/** The achievement's id, or `secret` for one that is not told yet. */
	readonly picture: string
	readonly paint: Category["paint"]
	readonly rim: Rim
	readonly h: Html.H<M>
}

/** A hexagonal badge, as wide as its box. The text beside it names it. */
export const badge = <M>({ picture, paint, rim, h }: BadgeInput<M>) => {
	const { face, low, light } = metals[rim]

	const fill = (d: string, color: string) => h.path.attrs({ d, fill: color })

	const line = (d: string, color: string, width: number) =>
		h.path.attrs({
			d,
			fill: "none",
			stroke: color,
			"stroke-width": String(width),
			"stroke-linejoin": "round",
			"stroke-linecap": "round",
		})

	const image = (name: string, box: Readonly<Record<"x" | "y" | "width" | "height", string>>) =>
		achievementPicture(name).pipe(
			Option.map(href => h.image.attrs({ href, ...box })),
			Option.toArray,
		)

	return h.svg
		.attrs({ viewBox: "-2 0 104 114", "aria-hidden": "true" })
		.class(cn("pointer-events-none block w-full overflow-visible select-none"))
		.children(
			h.path.attrs({
				d: outer,
				transform: "translate(0 3.5)",
				fill: ink,
				stroke: ink,
				"stroke-width": "5",
				"stroke-linejoin": "round",
				opacity: "0.24",
			}),
			fill(outer, face),
			fill("M50 107 94.2 81.5V30.5L50 5V15.5L85.1 35.8V76.2L50 96.5 14.9 76.2 5.8 81.5Z", low),
			line("M10.5 77V33L48 11.3", light, 2.4),
			line(outer, ink, 3.4),
			fill(inner, paint.base),
			fill("M50 15.5 85.1 35.8V76.2L50 96.5 15 76.2Q72 74 50 15.5Z", paint.low),
			fill("M14.9 76.2V35.8L50 15.5 54 17.8 19 38V78.5Z", paint.light),
			line(inner, ink, 2.6),
			...image(picture, { x: "15.2", y: "19.2", width: "69.6", height: "71.6" }),
			...Array.map(starsOf(rim), transform =>
				h.path.attrs({
					d: star,
					transform,
					fill: "#fffaf0",
					stroke: ink,
					"stroke-width": "2",
					"stroke-linejoin": "round",
				}),
			),
			...(rim === "diamond"
				? image("crest", { x: "23", y: "-15", width: "54", height: "38" })
				: []),
		)
}

type TierMarkInput<M> = {
	readonly tier: Tier
	readonly h: Html.H<M>
}

/** A tier at a glance: a small hexagon of its metal. The text beside it names it. */
export const tierMark = <M>({ tier, h }: TierMarkInput<M>) =>
	h.svg
		.attrs({ viewBox: "0 0 20 22", "aria-hidden": "true" })
		.class(cn("block w-full"))
		.children(
			h.path.attrs({ d: "M10 2 17.8 6.5V15.5L10 20 2.2 15.5V6.5Z", fill: metals[tier].face }),
			h.path.attrs({ d: "M10 2 17.8 6.5V15.5L10 20Z", fill: metals[tier].low }),
			h.path.attrs({
				d: "M10 2 17.8 6.5V15.5L10 20 2.2 15.5V6.5Z",
				fill: "none",
				stroke: ink,
				"stroke-width": "1.8",
				"stroke-linejoin": "round",
			}),
		)
