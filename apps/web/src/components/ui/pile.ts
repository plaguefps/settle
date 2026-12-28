import type { Message } from "../../app/message"
import type { PileSize } from "@settle/game-engine"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cn } from "../../lib/cn"

type CardPileInput = {
	readonly size: PileSize
	/** The size, corners and face of the card on top. */
	readonly face: string
	readonly children: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}

/** A pile of cards from the side: the more it holds, the higher the top card lies on the edges below it. */
export const cardPile = ({ size, face, children, h }: CardPileInput) =>
	h.span
		.attr("data-pile-size", String(size))
		.style({ "--pile": String(size) })
		.class(cn("card-pile", size === 0 && "opacity-35"))
		.children(
			h.span.class(cn("pile-edges")),
			h.span
				.attr("data-slot", "card")
				.class(cn(face, "pile-top grid place-items-center"))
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
