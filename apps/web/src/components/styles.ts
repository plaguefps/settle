import type { CardVector, PublicSeat } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { cva } from "class-variance-authority"
import { Array } from "effect"
import { formatCards } from "../app/wording"
import { cn } from "../cn"
import { glyph } from "./glyph"

type SeatColor = PublicSeat["color"]

export const focusRing = cn(
	"focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus",
)

/** Painted wood: a button has a side, and a press pushes it into the table. */
export const button = cva(
	cn(
		focusRing,
		"inline-flex items-center justify-center gap-2 font-bold whitespace-nowrap transition duration-120 ease-out",
	),
	{
		variants: {
			tone: {
				main: "bg-main text-white shadow-main not-disabled:active:translate-y-0.75 not-disabled:active:shadow-main-down disabled:bg-off disabled:text-off-ink disabled:shadow-off",
				plain:
					"bg-plain text-ink shadow-plain not-disabled:active:translate-y-0.75 not-disabled:active:shadow-plain-down disabled:bg-off disabled:text-off-ink disabled:shadow-off",
				/** No side at all, for the way out. */
				quiet:
					"underline decoration-ink/30 decoration-2 underline-offset-4 not-disabled:active:scale-97 disabled:text-off-ink",
			},
			size: {
				regular: "min-h-11 rounded-xl px-5 text-17",
				tight: "min-h-11 rounded-xl px-3 text-17",
				large: "min-h-15 rounded-2xl px-7 text-21",
			},
		},
		defaultVariants: { tone: "plain", size: "regular" },
	},
)

/** A resource card's colour, and the ink its glyph is drawn in. The consumer gives it a size. */
export const cardFace = cva("", {
	variants: {
		resource: {
			lumber: "bg-lumber text-lumber-on",
			wool: "bg-wool text-wool-on",
			grain: "bg-grain text-grain-on",
			brick: "bg-brick text-brick-on",
			ore: "bg-ore text-ore-on",
		} satisfies { readonly [Name in Resource]: string },
	},
})

/** A resource as a small glyph on the cloth, in a colour that reads there. */
export const glyphInk = cva("", {
	variants: {
		resource: {
			lumber: "text-lumber-glyph",
			wool: "text-wool-glyph",
			grain: "text-grain-glyph",
			brick: "text-brick-glyph",
			ore: "text-ore-glyph",
		} satisfies { readonly [Name in Resource]: string },
	},
})

/** A chip of a seat's paint. The name beside it says the colour too. */
export const dot = cva("size-4 flex-none rounded-sm shadow-dot", {
	variants: {
		color: {
			red: "bg-seat-red",
			blue: "bg-seat-blue",
			orange: "bg-seat-orange",
			white: "bg-seat-white",
		} satisfies { readonly [Name in SeatColor]: string },
	},
})

/** A slip of paper laid on the table. */
export const paper = cn("rounded-2xl bg-paper text-ink shadow-paper")

/** The larger sheet a player works on, such as a trade. */
export const mat = cn(
	"mat-width w-max rounded-3xl bg-paper px-4.5 pt-4 pb-5 text-ink shadow-mat phone:px-2.5 phone:pt-3 phone:pb-4",
)

export const matTitle = cn("mb-2.5 text-center text-18 font-bold")

export const matActions = cn("mt-3.5 flex flex-wrap items-center justify-center gap-2.5")

export const note = cn("text-16 text-soft")

/** A count on a dark chip, at the corner of what it counts. */
export const countChip = cn(
	"grid place-items-center rounded-lg bg-ink px-1.25 font-extrabold text-white tabular-nums",
)

/** The resources in a bundle of cards, in one order everywhere. */
export const held = (cards: CardVector) =>
	Array.filter(Resource.literals, resource => cards[resource] > 0)

/** Cards face up in a row, small: what an offer is made of. A screen reader hears them as a list. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const cardRow = <M>(h: Html.H<M>, cards: CardVector) =>
	h.span.children(
		h.span.class(cn("sr-only")).children(formatCards(cards)),
		h.span
			.attr("aria-hidden", "true")
			.class(cn("inline-flex flex-wrap gap-0.75 align-middle"))
			.children(
				...Array.flatMap(held(cards), resource => {
					const count = cards[resource]

					// More than four of a kind stack up as a number, so a big offer keeps to its slip.
					const drawn = Array.makeBy(count > 4 ? 1 : count, index =>
						h.span
							.key(`${resource}-${index}`)
							.class(
								cn(cardFace({ resource }), "grid h-9.5 w-7 place-items-center rounded-md p-0.75"),
							)
							.children(glyph(h, resource)),
					)

					return count > 4
						? [
								...drawn,
								h.span
									.key(`${resource}-count`)
									.class(cn("self-center font-extrabold"))
									.children(`×${count}`),
							]
						: drawn
				}),
			),
	)
