import type { Message } from "../../app/message"
import type { PileSize } from "@settle/game-engine"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { cn } from "../../lib/cn"

type CardPileInput = {
	readonly size: PileSize
	/** The size and corners of each card. */
	readonly format: string
	/** The colour of its cards. */
	readonly paint: string
	readonly children: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}

/** The cards that can lie under the top one, from the foot up. */
const under = [0, 1, 2] as const

/** A pile of cards, each laid a step up and to the left of the one below. An empty one keeps its place. */
export const cardPile = ({ size, format, paint, children, h }: CardPileInput) =>
	h.span
		.attr("data-pile-size", String(size))
		.class(cn("card-pile"))
		.children(
			...Array.map(under, step =>
				h.span
					.key(`under-${step}`)
					.style({ "--at": String(step) })
					.class(cn(format, paint, "pile-card border-white", step >= size - 1 && "invisible")),
			),
			h.span
				.key("top")
				.attr("data-slot", "card")
				.style({ "--at": String(Math.max(size - 1, 0)) })
				.class(
					cn(
						format,
						"pile-card grid place-items-center",
						size === 0
							? "border-dashed border-ink/35 shadow-none [&>img]:opacity-35"
							: cn(paint, "border-white"),
					),
				)
				.children(...children),
		)

/** How thick a pile looks, in words. */
export const pileWords = {
	0: "none left",
	1: "a thin pile",
	2: "less than half left",
	3: "more than half left",
	4: "a thick pile",
} as const satisfies Record<PileSize, string>
