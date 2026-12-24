import type { DevelopmentCard } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { cn } from "../../lib/cn"
import { developmentWords } from "../../lib/wording"
import { developmentPicture } from "../ui/glyph"
import { cardBadge, focusRing } from "../ui/styles"

/** The size of a development card in the hand, and of one on its way there. */
export const developmentSize = cn("h-28 w-23 laptop:h-23 laptop:w-19 phone:h-20.5 phone:w-17")

/** A development card's frame, by whether this seat may play it now. */
export const developmentCard = cva(
	cn(
		developmentSize,
		focusRing,
		"relative block rounded-xl transition-transform duration-160 ease-out not-data-disabled:active:scale-98 phone:rounded-lg",
	),
	{ variants: { playable: { true: "shadow-playable", false: "shadow-card" } } },
)

type FaceInput<M> = {
	readonly card: DevelopmentCard
	readonly count: number
	/** Whether it was bought this turn, so it waits for the next. */
	readonly fresh: boolean
	readonly h: Html.H<M>
}

/** What a development card shows: its scene, its name, and whether it waits for the next turn. */
export const developmentFace = <M>({ card, count, fresh, h }: FaceInput<M>) => {
	const { name, does } = developmentWords[card]
	const soon = fresh && card !== "victory-point"

	return [
		h.span
			.class(
				cn(
					"flex size-full flex-col overflow-hidden rounded-xl border-5 border-white bg-white laptop:border-4 phone:rounded-lg phone:border-3",
				),
			)
			.children(
				h.span
					.class(cn("block min-h-0 flex-1", soon && "opacity-75 saturate-35"))
					.children(developmentPicture(h, card)),
				h.span
					.class(
						cn(
							"grid min-h-5.5 flex-none place-items-center border-t-2 border-ink bg-paper px-1.5 text-13 leading-none font-extrabold tracking-tight text-balance text-ink laptop:min-h-5 laptop:text-12 phone:min-h-4.5 phone:px-1 phone:text-11",
						),
					)
					.children(
						h.span.children(
							name,
							...(count > 1 ? [h.span.class(cn("sr-only")).children(` ×${count}`)] : []),
						),
					),
			),
		h.span.class(cn("sr-only")).children(". "),
		h.span
			.class(
				soon
					? cn(
							"absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-ink px-1.5 py-1 text-11 leading-none font-bold whitespace-nowrap text-white",
						)
					: cn("sr-only"),
			)
			.children(soon ? "Next turn" : does),
		...(count > 1
			? [h.span.attr("aria-hidden", "true").class(cardBadge).children(String(count))]
			: []),
	]
}
