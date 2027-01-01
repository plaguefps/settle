import type { CardVector, TradeTerms } from "@settle/game-engine"
import type { Resource } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { cn } from "../../lib/cn"
import { formatCards } from "../../lib/wording"
import { glyph } from "../ui/glyph"
import { cardBadge, cardFace, held } from "../ui/styles"

/** Which way cards go, as this seat sees it: down to it, or up and away. */
export type Way = "get" | "give"

/** A trade as this seat sees it, whoever offers it. */
export type Deal = { readonly [Name in Way]: CardVector }

/** The terms of a trade this seat offers. */
export const ownDeal = ({ give, receive }: TradeTerms): Deal => ({ get: receive, give })

/** The terms of a trade another seat offers to this one. */
export const askedDeal = ({ give, receive }: TradeTerms): Deal => ({ get: give, give: receive })

/** What a seat gets is always over what it gives. */
export const ways = ["get", "give"] as const

export const wayTitles = { get: "You get", give: "You give" } as const

const wash = { get: "bg-gain-wash", give: "bg-short-wash" } as const

const ink = { get: "text-gain", give: "text-short" } as const

const paint = { get: "bg-gain", give: "bg-short" } as const

/** One side of a trade, washed in its colour. */
export const lane = cva("rounded-2xl px-3", { variants: { way: wash } })

/** The ring round a card picked for a side. */
export const pickedRing = { get: "picked-ring ring-gain", give: "picked-ring ring-short" } as const

type WayInput<M> = { readonly way: Way; readonly h: Html.H<M> }

const arrow = <M>({ way, h }: WayInput<M>) =>
	h.svg
		.attrs({
			viewBox: "0 0 24 24",
			fill: "currentColor",
			stroke: "currentColor",
			"stroke-width": "2.4",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.class(cn("size-full"))
		.children(
			h.path.attr(
				"d",
				way === "get" ? "M9 3.5h6V12h5l-8 8.5L4 12h5z" : "M9 20.5h6V12h5l-8-8.5L4 12h5z",
			),
		)

const heading = cva("flex flex-none items-center text-18 leading-tight font-extrabold", {
	variants: {
		way: ink,
		layout: {
			/** The arrow over the words, at the left end of the lane. */
			over: "w-17 flex-col gap-1.5 text-center",
			/** The same, but on a phone a line of its own over the cards. */
			above:
				"w-17 flex-col gap-1.5 text-center phone:w-full phone:flex-row phone:gap-2 lying:w-17 lying:flex-col lying:gap-1",
			/** The arrow before the words. */
			inline: "w-27 gap-2",
		},
	},
})

type HeadingInput<M> = WayInput<M> & { readonly layout: "over" | "above" | "inline" }

/** Which side of the trade a lane is: an arrow, and the words for it. */
export const laneHeading = <M>({ way, layout, h }: HeadingInput<M>) =>
	h.p
		.key("heading")
		.class(heading({ way, layout }))
		.children(
			h.span
				.class(
					cn("grid size-8 flex-none place-items-center rounded-lg p-1.25 text-white", paint[way]),
				)
				.children(arrow({ way, h })),
			wayTitles[way],
		)

/** How many cards of a kind are drawn. With many kinds there is room for fewer, and the number says the rest. */
const drawnOf = (kinds: number) => (count: number) => Math.min(count, kinds > 2 ? 2 : 4)

/** How much of a card's width shows from under the next one of its kind, as `deal-card` lays them. */
const step = 0.35

/** How many card widths a side takes, side by side. */
const unitsOf = (cards: CardVector) => {
	const kinds = held(cards)

	return Array.reduce(
		kinds,
		0,
		(sum, resource) => sum + 1 + (drawnOf(kinds.length)(cards[resource]) - 1) * step,
	)
}

type PileInput<M> = WayInput<M> & {
	readonly resource: Resource
	readonly count: number
	/** How many of them this seat can lay down. */
	readonly has: number
	readonly drawn: number
}

/** The cards of one kind, each partly over the one before. One this seat lacks is an empty place for it. */
const pile = <M>({ resource, count, has, drawn, way, h }: PileInput<M>) => {
	// However few are drawn, the last one shows that some are missing.
	const real = has >= count ? drawn : Math.min(has, drawn - 1)

	return h.span.class(cn("relative flex")).children(
		...Array.makeBy(drawn, index =>
			h.span
				.key(String(index))
				.attr("data-slot", index < real ? "offer-card" : "missing-card")
				.class(
					cn(
						"deal-card grid aspect-card flex-none place-items-center rounded-xl phone:rounded-lg",
						index < real
							? cn(cardFace({ resource }), "border-4 border-white shadow-card phone:border-3")
							: "border-3 border-dashed border-ink/40 bg-paper",
					),
				)
				.children(
					h.span
						.class(cn("size-3/4", index >= real && "opacity-35 grayscale"))
						.children(glyph(h, resource)),
				),
		),
		...(count > 1
			? [
					h.span
						.key("count")
						.class(cn(cardBadge, "-top-2 -right-2 z-1", paint[way]))
						.children(String(count)),
				]
			: []),
	)
}

type DealLanesInput<M> = {
	readonly deal: Deal
	/** This seat's hand, where it is asked to pay from it. */
	readonly hand: Option.Option<CardVector>
	/** Smaller, over what the others answer. */
	readonly small: boolean
	readonly h: Html.H<M>
}

/** What changes hands: a lane of cards for what this seat gets, over one for what it gives. */
export const dealLanes = <M>({ deal, hand, small, h }: DealLanesInput<M>) => {
	const kinds = Math.max(held(deal.get).length, held(deal.give).length)

	return h.div
		.key("deal")
		.class(cn("grid w-full gap-2 lying:gap-1.5", small ? "deal-small" : "deal-large"))
		.style({
			"--units": String(Math.max(unitsOf(deal.get), unitsOf(deal.give))),
			"--kinds": String(kinds),
		})
		.children(
			...Array.map(ways, way => {
				const cards = deal[way]
				const payer = way === "give" ? hand : Option.none()
				const shown = held(cards)

				return h.div
					.key(way)
					.class(
						cn(
							lane({ way }),
							"relative flex items-center gap-3",
							small ? "py-2 lying:py-1" : "py-3 lying:py-2",
						),
					)
					.children(
						laneHeading({ way, layout: small ? "inline" : "over", h }),
						h.span.class(cn("sr-only")).children(formatCards(cards)),
						h.span
							.key("cards")
							.attr("aria-hidden", "true")
							.class(cn("flex flex-1 items-start justify-center gap-3"))
							.children(
								...Array.map(shown, (resource, index) => {
									const count = cards[resource]

									const has = Option.match(payer, {
										onNone: () => count,
										onSome: hand => hand[resource],
									})

									return h.span
										.key(resource)
										.class(
											cn(
												"grid justify-items-center gap-1",
												!small && (way === "get" ? "animate-come" : "animate-go"),
											),
										)
										.style({ animationDelay: `${90 + index * 40}ms` })
										.children(
											pile({ resource, count, has, drawn: drawnOf(shown.length)(count), way, h }),
											// A phone's sheet lies over the hand. What is short is told in words below.
											...(Option.isSome(payer) && has >= count
												? [
														h.span
															.key("have")
															.attr("data-slot", "have")
															.class(
																cn(
																	"hidden text-13 leading-tight font-semibold whitespace-nowrap text-soft phone:block",
																),
															)
															.children(`of your ${has}`),
													]
												: []),
										)
								}),
							),
						// Where the cards leave room, the arrow again, large and faint.
						...(small || kinds > 2
							? []
							: [
									h.span
										.key("ghost")
										.class(
											cn(
												"pointer-events-none absolute right-2 size-20 opacity-10 phone:hidden",
												ink[way],
											),
										)
										.children(arrow({ way, h })),
								]),
					)
			}),
		)
}

type DealChipsInput<M> = { readonly deal: Deal; readonly h: Html.H<M> }

/** A trade within a line of text. A screen reader hears `you get 1 ore, you give 2 brick`. */
export const dealChips = <M>({ deal, h }: DealChipsInput<M>) =>
	h.span.class(cn("inline-flex flex-wrap items-center gap-1.5 align-middle")).children(
		...Array.map(ways, way =>
			h.span
				.key(way)
				.class(cn("inline-flex items-center gap-1 rounded-lg py-0.75 pr-1.5 pl-1", wash[way]))
				.children(
					h.span
						.class(cn("sr-only"))
						.children(`${way === "get" ? "you get" : ", you give"} ${formatCards(deal[way])}`),
					h.span.class(cn("size-4.5 flex-none", ink[way])).children(arrow({ way, h })),
					...Array.map(held(deal[way]), resource =>
						h.span
							.key(resource)
							.attr("aria-hidden", "true")
							.class(cn("inline-flex items-center gap-0.5 font-extrabold text-ink"))
							.children(
								...(deal[way][resource] > 1
									? [
											// Drawn and not written, since the words before it say the number.
											h.span
												.key("count")
												.attr("data-count", String(deal[way][resource]))
												.class(cn("drawn-count")),
										]
									: []),
								h.span
									.key("card")
									.class(
										cn(
											cardFace({ resource }),
											"grid aspect-card h-7.5 place-items-center rounded-sm p-px",
										),
									)
									.children(glyph(h, resource)),
							),
					),
				),
		),
	)
